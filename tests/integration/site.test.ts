import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@libsql/client";
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { categories, products, promotions, shopInfo } from "@/db/schema";
import { fileSeedAssets, runSeed, seedConfigFromEnv } from "@/db/seed";
import { DAILY_PRODUCT_SEED, DEMO_ABOUT, DEMO_PROMOTIONS, HERO_IMAGE_PATHNAME, LEGACY_FACEBOOK_URL, LEGACY_HERO_IMAGE_PATHNAME, SHOP_INFO_SEED, SHOP_LINKS, SITE_VIDEO_SEED } from "@/db/seed-site";
import { ScryptPasswordHasher } from "@/modules/auth/infrastructure/scrypt-password-hasher";
import type { Promotion } from "@/modules/promotions/domain/promotion";
import type { ShopInfo } from "@/modules/site/domain/shop-info";
import { createContainer, type Container } from "@/shared/container";
import { FakeImageStorage } from "@/shared/images/adapters";
import { createTestDatabase, type TestDatabase } from "./helpers/test-db";

// M8 through the real route.ts modules (as in catalog.test.ts): only the
// session lookup and the container are swapped for the test ones.
const state = vi.hoisted(() => ({ app: null as Container | null, token: undefined as string | undefined }));
vi.mock("@/shared/container", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/container")>()),
  getContainer: () => state.app!,
}));
vi.mock("@/shared/auth/dal", async () => {
  const { createAuthGuard } = await import("@/shared/auth/guard");
  return createAuthGuard(async () => state.token, (token) => state.app!.auth.resolveSession(token));
});

const shopInfoRoute = await import("@/app/api/site/shop-info/route");
const siteImagesRoute = await import("@/app/api/site/images/route");
const promotionsRoute = await import("@/app/api/promotions/route");
const promotionRoute = await import("@/app/api/promotions/[id]/route");
const productRoute = await import("@/app/api/catalog/products/[id]/route");
const categoryRoute = await import("@/app/api/catalog/categories/[id]/route");

const hasher = new ScryptPasswordHasher({ N: 2 ** 10, r: 8, p: 1, keyLength: 32, saltLength: 16 });
const config = seedConfigFromEnv({
  SEED_ADMIN_EMAIL: "admin@rosinelda.test",
  SEED_ADMIN_PASSWORD: "admin-demo-123",
  SEED_CASHIER_EMAIL: "cajero@rosinelda.test",
  SEED_CASHIER_PASSWORD: "cajero-demo-123",
});
const assets = fileSeedAssets(fileURLToPath(new URL("../../assets/images", import.meta.url)));
// A real 1 × 1 PNG: uploads are decoded since phase 8 (D-032), so a bare signature no longer passes.
const PNG = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
const DAY = 24 * 60 * 60 * 1000;

let t: TestDatabase;
let images: FakeImageStorage;
let tokens: { admin: string; cashier: string };

beforeEach(async () => {
  t = await createTestDatabase();
  images = new FakeImageStorage();
  state.app = createContainer(t, { hasher }, { images });
  await runSeed(t, config, hasher, { images, assets });
  const login = (email: string, password: string) => state.app!.auth.login({ email, password }).then((r) => r.token);
  tokens = { admin: await login(config.admin.email, config.admin.password), cashier: await login(config.cashier.email, config.cashier.password) };
});
afterEach(() => {
  state.token = undefined;
  t.close();
});

type Handler = (request: Request, context: never) => Promise<Response>;
type ApiBody = { error?: { code: string; message: string; issues?: { path: string }[] }; shopInfo?: ShopInfo; promotion?: Promotion; promotions?: Promotion[]; nowMs?: number; url?: string };

/** Calls a route handler as `as` with an optional JSON body and `[id]` param. */
async function call(handler: Handler, { as = "admin", method = "GET", body, id }: { as?: "admin" | "cashier" | "anon"; method?: string; body?: unknown; id?: number } = {}) {
  state.token = as === "anon" ? undefined : tokens[as];
  const init: RequestInit = { method };
  if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers = { "content-type": "application/json" };
  }
  const res = await handler(new Request("http://localhost/api/x", init), { params: Promise.resolve({ id: String(id ?? 0) }) } as never);
  return { status: res.status, body: (await res.json()) as ApiBody };
}

const site = () => state.app!.site.publicSite();
const shopRow = async () => (await t.db.select().from(shopInfo))[0];
/** Columns the PUT body never carries: the key, the audit pair and the seeded video (D-037). */
const NOT_IN_FORM = ["id", "updatedAt", "updatedBy", "videoMp4Url", "videoWebmUrl", "videoPosterUrl", "dailyProductId", "dailyNote"];
/** The full PUT body for the current row, with `patch` applied. */
async function shopBody(patch: Record<string, unknown> = {}) {
  const row = await shopRow();
  const fields = Object.fromEntries(Object.entries(row).filter(([key]) => !NOT_IN_FORM.includes(key)));
  return { expectedUpdatedAt: row.updatedAt, ...fields, ...patch };
}
async function insertPromotion(values: Partial<typeof promotions.$inferInsert> & { title: string }) {
  const [row] = await t.db.insert(promotions).values(values).returning({ id: promotions.id });
  return row.id;
}

const FAKE = "https://images.fake.test/";

describe("seed of shop_info (D-031, D-037)", () => {
  it("creates the row with the real data and links, the demo «about», the Copa Frisky photo and that product on the hero, and the video", async () => {
    const { id, updatedAt, updatedBy, heroImageUrl, featuredProductId, videoMp4Url, videoWebmUrl, videoPosterUrl, dailyProductId, dailyNote, ...fields } = await shopRow();
    expect({ id, updatedBy }).toEqual({ id: 1, updatedBy: null });
    expect(updatedAt).toBeGreaterThan(0);
    expect(fields).toEqual(SHOP_INFO_SEED);
    expect(fields).toMatchObject(SHOP_LINKS);
    expect({ videoMp4Url, videoWebmUrl, videoPosterUrl }).toEqual({
      videoMp4Url: FAKE + SITE_VIDEO_SEED.mp4.pathname,
      videoWebmUrl: FAKE + SITE_VIDEO_SEED.webm.pathname,
      videoPosterUrl: FAKE + SITE_VIDEO_SEED.poster.pathname,
    });
    for (const v of Object.values(SITE_VIDEO_SEED)) expect(images.files.get(v.pathname)?.contentType, v.pathname).toBe(v.contentType);
    // The committed renditions are the light ones of D-037, not an original from the zip.
    expect(images.files.get(SITE_VIDEO_SEED.mp4.pathname)!.data.byteLength).toBeLessThan(1_000_000);
    expect(images.files.get(SITE_VIDEO_SEED.webm.pathname)!.data.byteLength).toBeLessThan(1_000_000);
    expect((await site()).video).toEqual({ mp4Url: videoMp4Url, webmUrl: videoWebmUrl, posterUrl: videoPosterUrl });
    expect(heroImageUrl).toBe(`https://images.fake.test/${HERO_IMAGE_PATHNAME}`);
    expect(images.files.has(HERO_IMAGE_PATHNAME)).toBe(true);
    const [frisky] = await t.db.select({ id: products.id }).from(products).where(eq(products.name, "Copa Frisky"));
    expect(featuredProductId).toBe(frisky.id);
    const { featured } = await site();
    expect(featured).toMatchObject({ id: frisky.id, name: "Copa Frisky", categoryName: "Copas", priceCents: 425 });
    // D-045: the demo starts with a «Helado del día», which the home page reads.
    const [amor] = await t.db.select({ id: products.id }).from(products).where(eq(products.name, DAILY_PRODUCT_SEED.name));
    expect({ dailyProductId, dailyNote }).toEqual({ dailyProductId: amor.id, dailyNote: DAILY_PRODUCT_SEED.note });
    expect((await site()).daily).toMatchObject({ id: amor.id, name: "Copa Amor", note: DAILY_PRODUCT_SEED.note });
  });

  it("a re-run swaps only the hero seeded before the redesign, moving the concurrency token; one set in the panel stays", async () => {
    const legacy = `https://images.fake.test/${LEGACY_HERO_IMAGE_PATHNAME}`;
    await t.db.update(shopInfo).set({ heroImageUrl: legacy });
    const before = (await shopRow()).updatedAt;
    const result = await runSeed(t, config, hasher, { images, assets });
    expect(result.heroImageReplaced).toBe(true);
    const after = await shopRow();
    expect(after.heroImageUrl).toBe(`https://images.fake.test/${HERO_IMAGE_PATHNAME}`);
    expect(after.updatedAt).toBeGreaterThan(before);

    const own = "https://images.fake.test/site/uploads/propia.webp";
    await t.db.update(shopInfo).set({ heroImageUrl: own });
    images.files.clear();
    expect((await runSeed(t, config, hasher, { images, assets })).heroImageReplaced).toBe(false);
    expect((await shopRow()).heroImageUrl).toBe(own);
    expect(images.files.size).toBe(0);
  });

  it("a second run neither overwrites what the panel edited nor uploads the cover again", async () => {
    await t.db.update(shopInfo).set({ openingHours: "Lunes a sábado" });
    images.files.clear();
    const result = await runSeed(t, config, hasher, { images, assets });
    expect(result.shopInfoCreated).toBe(false);
    expect((await shopRow()).openingHours).toBe("Lunes a sábado");
    expect(images.files.size).toBe(0);
  });

  it("seeds the demo promotions once, each saying it is a demo, and they show on the site", async () => {
    const titles = DEMO_PROMOTIONS.map((p) => p.title);
    expect((await site()).promotions.map((p) => p.title)).toEqual(titles);
    for (const p of (await site()).promotions) expect(p.description).toMatch(/demostración\.$/);
    expect((await runSeed(t, config, hasher, { images, assets })).promotionsCreated).toBe(0);
    expect(await t.db.select().from(promotions)).toHaveLength(titles.length);
  });

  it("a re-run fills the empty public fields, the old Facebook link and a missing video, moving the token; panel values stay", async () => {
    await t.db.update(shopInfo).set({
      about: null,
      whatsappUrl: null,
      instagramUrl: null,
      facebookUrl: LEGACY_FACEBOOK_URL,
      phone: null,
      tagline: "Frase del panel",
      videoMp4Url: null,
      videoWebmUrl: null,
      videoPosterUrl: null,
    });
    const [fresas] = await t.db.select().from(products).where(eq(products.name, "Fresas con crema"));
    const [latte] = await t.db.select().from(products).where(eq(products.name, "Latte frío"));
    await t.db.update(products).set({ description: null }).where(eq(products.id, fresas.id));
    await t.db.update(products).set({ description: "Escrita en el panel" }).where(eq(products.id, latte.id));
    const before = await shopRow();
    images.files.clear();

    const result = await runSeed(t, config, hasher, { images, assets });
    expect(result).toMatchObject({ shopInfoCreated: false, shopInfoFilled: true, descriptionsFilled: 1, promotionsCreated: 0 });
    const after = await shopRow();
    expect(after).toMatchObject({ about: DEMO_ABOUT, phone: SHOP_INFO_SEED.phone, tagline: "Frase del panel", email: null, tiktokUrl: null, ...SHOP_LINKS });
    expect(after.videoMp4Url).toBe(FAKE + SITE_VIDEO_SEED.mp4.pathname);
    expect(after.updatedAt).toBeGreaterThan(before.updatedAt);
    expect(images.files.size).toBe(3); // the video again, not the hero
    const descriptions = await t.db.select({ id: products.id, description: products.description, version: products.version }).from(products);
    expect(descriptions.find((p) => p.id === fresas.id)).toMatchObject({ description: "Fresas frescas con crema batida.", version: fresas.version });
    expect(descriptions.find((p) => p.id === latte.id)?.description).toBe("Escrita en el panel");

    // Nothing left to fill: the row and its token stay.
    expect((await runSeed(t, config, hasher, { images, assets })).shopInfoFilled).toBe(false);
    expect(await shopRow()).toEqual(after);
  });

  it("a Facebook link set in the panel is never replaced by the seed", async () => {
    const own = "https://www.facebook.com/otra-pagina";
    await t.db.update(shopInfo).set({ facebookUrl: own });
    await runSeed(t, config, hasher, { images, assets });
    expect((await shopRow()).facebookUrl).toBe(own);
  });
});

describe("authorisation of the site and promotion routes (site.manage, D-020)", () => {
  const writes: [string, Handler, string, () => Promise<unknown>][] = [
    ["PUT /site/shop-info", shopInfoRoute.PUT, "PUT", () => shopBody({ tagline: "Cambiada" })],
    ["POST /promotions", promotionsRoute.POST, "POST", async () => ({ title: "Nueva" })],
    ["PATCH /promotions/:id", promotionRoute.PATCH, "PATCH", async () => ({ expectedUpdatedAt: (await t.db.select().from(promotions).where(eq(promotions.title, "Existente")))[0].updatedAt, active: false })],
  ];

  it.each(writes)("%s: 401 anonymous, 403 cashier with nothing written, 2xx admin", async (_name, handler, method, body) => {
    const id = await insertPromotion({ title: "Existente" });
    const snapshot = async () => ({ shop: await t.db.select().from(shopInfo), promotions: await t.db.select().from(promotions) });
    const before = await snapshot();
    expect((await call(handler, { as: "anon", method, body: await body(), id })).status).toBe(401);
    const denied = await call(handler, { as: "cashier", method, body: await body(), id });
    expect(denied).toEqual({ status: 403, body: { error: { code: "FORBIDDEN", message: expect.any(String) } } });
    expect(await snapshot()).toEqual(before);
    expect((await call(handler, { as: "admin", method, body: await body(), id })).status).toBeLessThan(300);
  });

  it("reads are for administrators too: the cashier gets 403 on the shop info and the promotion list", async () => {
    const id = await insertPromotion({ title: "Existente" });
    expect((await call(shopInfoRoute.GET, { as: "cashier" })).status).toBe(403);
    expect((await call(promotionsRoute.GET, { as: "cashier" })).status).toBe(403);
    expect((await call(promotionRoute.GET, { as: "cashier", id })).status).toBe(403);
    expect((await call(shopInfoRoute.GET)).body.shopInfo?.name).toBe("La Rosinelda");
  });

  it("image upload: 403 for the cashier with nothing stored; the admin's lands under site/uploads", async () => {
    const upload = async (as: "admin" | "cashier") => {
      state.token = tokens[as];
      const form = new FormData();
      form.set("file", new Blob([Buffer.from(PNG)]), "foto.png");
      const res = await siteImagesRoute.POST(new Request("http://localhost/api/site/images", { method: "POST", body: form }), {} as never);
      return { status: res.status, body: (await res.json()) as ApiBody };
    };
    const before = images.files.size;
    expect((await upload("cashier")).status).toBe(403);
    expect(images.files.size).toBe(before);
    const ok = await upload("admin");
    expect(ok.status).toBe(201);
    expect(ok.body.url).toMatch(/^https:\/\/images\.fake\.test\/site\/uploads\/.+\.png$/);
  });

  it("there is no DELETE: promotions are deactivated, never removed", () => {
    expect("DELETE" in promotionRoute).toBe(false);
    expect("DELETE" in promotionsRoute).toBe(false);
  });
});

describe("shop information (M8)", () => {
  it("an admin edit shows on the public site, and a blank field is cleared and hidden", async () => {
    const links = { facebookUrl: "https://www.facebook.com/rosinelda.demo", instagramUrl: "https://instagram.com/rosinelda.demo", whatsappUrl: "https://wa.me/593990000000" };
    const res = await call(shopInfoRoute.PUT, { method: "PUT", body: await shopBody({ tagline: "Nueva frase", phone: "  ", ...links }) });
    expect(res.status).toBe(200);
    expect(res.body.shopInfo).toMatchObject({ tagline: "Nueva frase", phone: null, ...links });
    expect(res.body.shopInfo).not.toHaveProperty("videoMp4Url"); // the form never sees the video
    const { shop, video } = await site();
    expect(shop).toMatchObject({ tagline: "Nueva frase", phone: null, ...links });
    expect(video).not.toBeNull(); // a form save leaves the seeded video alone
    const row = await shopRow();
    expect(row.updatedBy).not.toBeNull();
  });

  it("a stale form is refused with 409 and nothing is written", async () => {
    const stale = await shopBody({ tagline: "Primera" });
    expect((await call(shopInfoRoute.PUT, { method: "PUT", body: stale })).status).toBe(200);
    const before = await shopRow();
    const second = await call(shopInfoRoute.PUT, { method: "PUT", body: { ...stale, tagline: "Segunda" } });
    expect(second.status).toBe(409);
    expect(second.body.error?.code).toBe("SHOP_INFO_CHANGED");
    expect(await shopRow()).toEqual(before);
  });

  it("two saves in the same millisecond still move the token", async () => {
    const body = await shopBody({ tagline: "A" });
    await call(shopInfoRoute.PUT, { method: "PUT", body });
    const first = await shopRow();
    await t.db.update(shopInfo).set({ updatedAt: sql`${first.updatedAt} + 100000` }); // a clock behind the stored value
    const ahead = (await shopRow()).updatedAt;
    await call(shopInfoRoute.PUT, { method: "PUT", body: await shopBody({ tagline: "B" }) });
    expect((await shopRow()).updatedAt).toBe(ahead + 1);
  });

  it("refuses a picture from another host and invalid fields (422) without writing", async () => {
    const before = await shopRow();
    const foreign = await call(shopInfoRoute.PUT, { method: "PUT", body: await shopBody({ heroImageUrl: "https://example.com/x.webp" }) });
    expect(foreign.status).toBe(422);
    const invalid = await call(shopInfoRoute.PUT, { method: "PUT", body: await shopBody({ facebookUrl: "https://example.com/x", email: "x@" }) });
    expect(invalid.status).toBe(422);
    expect(invalid.body.error?.issues?.map((i) => i.path).sort()).toEqual(["email", "facebookUrl"]);
    expect(await shopRow()).toEqual(before);
  });

  it.each([
    ["Facebook over http", { facebookUrl: "http://www.facebook.com/rosineldaec" }, "facebookUrl"],
    ["Facebook on fb.com", { facebookUrl: "https://fb.com/rosineldaec" }, "facebookUrl"],
    ["Facebook behind credentials", { facebookUrl: "https://www.facebook.com@evil.test/x" }, "facebookUrl"],
    ["Instagram on a look-alike", { instagramUrl: "https://instagram.com.evil.test/rosinelda_ec" }, "instagramUrl"],
    ["WhatsApp on api.whatsapp.com", { whatsappUrl: "https://api.whatsapp.com/send?phone=593992579079" }, "whatsappUrl"],
    ["WhatsApp as javascript:", { whatsappUrl: "javascript:alert(1)//wa.me" }, "whatsappUrl"],
  ])("refuses %s with 422 and writes nothing (D-037)", async (_label, patch, path) => {
    const before = await shopRow();
    const res = await call(shopInfoRoute.PUT, { method: "PUT", body: await shopBody(patch) });
    expect(res.status).toBe(422);
    expect(res.body.error?.issues?.map((i) => i.path)).toEqual([path]);
    expect(await shopRow()).toEqual(before);
  });
});

describe("hero's featured product (D-035)", () => {
  const productNamed = async (name: string) => (await t.db.select().from(products).where(eq(products.name, name)))[0];

  it("an admin picks another product and the site names it with its live price", async () => {
    const tropical = await productNamed("Copa Tropical");
    const res = await call(shopInfoRoute.PUT, { method: "PUT", body: await shopBody({ featuredProductId: tropical.id }) });
    expect(res.status).toBe(200);
    expect((await site()).featured).toMatchObject({ id: tropical.id, name: "Copa Tropical", priceCents: tropical.priceCents });
    await call(productRoute.PATCH, { method: "PATCH", id: tropical.id, body: { expectedVersion: tropical.version, priceCents: 444 } });
    expect((await site()).featured?.priceCents).toBe(444);
  });

  it("clearing it leaves the photo alone", async () => {
    expect((await call(shopInfoRoute.PUT, { method: "PUT", body: await shopBody({ featuredProductId: null }) })).status).toBe(200);
    expect((await shopRow()).featuredProductId).toBeNull();
    expect((await site()).featured).toBeNull();
  });

  it("refuses a product that is not on sale or does not exist (422) without writing", async () => {
    const mix = await productNamed("Copa Mix");
    await call(productRoute.PATCH, { method: "PATCH", id: mix.id, body: { expectedVersion: mix.version, active: false } });
    const before = await shopRow();
    for (const featuredProductId of [mix.id, 999_999]) {
      const res = await call(shopInfoRoute.PUT, { method: "PUT", body: await shopBody({ featuredProductId }) });
      expect(res.status).toBe(422);
      expect(res.body.error?.issues?.map((i) => i.path)).toEqual(["featuredProductId"]);
    }
    expect(await shopRow()).toEqual(before);
  });

  it("a featured product deactivated later disappears from the hero, not the stored choice", async () => {
    const frisky = await productNamed("Copa Frisky");
    await call(productRoute.PATCH, { method: "PATCH", id: frisky.id, body: { expectedVersion: frisky.version, active: false } });
    expect((await site()).featured).toBeNull();
    expect((await shopRow()).featuredProductId).toBe(frisky.id);
  });
});

describe("public menu follows the catalogue (M8: a panel change shows on the site)", () => {
  const menuProduct = async (name: string) => (await site()).menu.flatMap((s) => s.products).find((p) => p.name === name);

  it("a price edited through the catalogue route is the price the site shows", async () => {
    const [copa] = await t.db.select().from(products).where(eq(products.name, "Copa Rosinelda"));
    expect((await menuProduct("Copa Rosinelda"))?.priceCents).toBe(copa.priceCents);
    expect((await call(productRoute.PATCH, { method: "PATCH", id: copa.id, body: { expectedVersion: copa.version, priceCents: 512 } })).status).toBe(200);
    expect((await menuProduct("Copa Rosinelda"))?.priceCents).toBe(512);
  });

  it("an inactive product, or a product of an inactive category, is not on the site", async () => {
    const [copa] = await t.db.select().from(products).where(eq(products.name, "Copa Rosinelda"));
    await call(productRoute.PATCH, { method: "PATCH", id: copa.id, body: { expectedVersion: copa.version, active: false } });
    expect(await menuProduct("Copa Rosinelda")).toBeUndefined();
    const [bebidas] = await t.db.select().from(categories).where(eq(categories.slug, "bebidas"));
    await call(categoryRoute.PATCH, { method: "PATCH", id: bebidas.id, body: { active: false } });
    expect((await site()).menu.map((s) => s.categoryName)).not.toContain(bebidas.name);
  });

  it("the menu keeps the catalogue order: categories by sort order, products by name", async () => {
    const menu = (await site()).menu;
    const sorted = await t.db.select({ id: categories.id }).from(categories).where(eq(categories.active, true)).orderBy(categories.sortOrder, categories.name);
    expect(menu.map((s) => s.categoryId)).toEqual(sorted.map((c) => c.id).filter((id) => menu.some((s) => s.categoryId === id)));
    for (const section of menu) expect(section.products.map((p) => p.name)).toEqual([...section.products.map((p) => p.name)].sort((a, b) => a.localeCompare(b, "en")));
  });
});

describe("promotions (M8)", () => {
  // These cases count the live promotions exactly; start without the seeded demo ones (D-037).
  beforeEach(async () => {
    await t.db.delete(promotions);
  });

  it("created by the admin, shown on the site; deactivated, hidden; reactivated, shown again", async () => {
    const created = await call(promotionsRoute.POST, { method: "POST", body: { title: "  2x1 en copas ", description: "Solo los martes." } });
    expect(created.status).toBe(201);
    const promotion = created.body.promotion!;
    expect(promotion).toMatchObject({ title: "2x1 en copas", description: "Solo los martes.", active: true, startsAt: null, endsAt: null });
    expect((await site()).promotions.map((p) => p.title)).toEqual(["2x1 en copas"]);

    const off = await call(promotionRoute.PATCH, { method: "PATCH", id: promotion.id, body: { expectedUpdatedAt: promotion.updatedAt, active: false } });
    expect(off.status).toBe(200);
    expect((await site()).promotions).toEqual([]);
    const on = await call(promotionRoute.PATCH, { method: "PATCH", id: promotion.id, body: { expectedUpdatedAt: off.body.promotion!.updatedAt, active: true, title: "3x2 en copas" } });
    expect(on.status).toBe(200);
    expect((await site()).promotions.map((p) => p.title)).toEqual(["3x2 en copas"]);
  });

  it("the site shows only active promotions whose window contains the database clock, in sort order", async () => {
    const now = (await call(promotionsRoute.GET)).body.nowMs!;
    await insertPromotion({ title: "Sin fechas", sortOrder: 2 });
    await insertPromotion({ title: "Vigente", startsAt: now - DAY, endsAt: now + DAY, sortOrder: 1 });
    await insertPromotion({ title: "Futura", startsAt: now + DAY });
    await insertPromotion({ title: "Vencida", startsAt: now - 2 * DAY, endsAt: now - DAY });
    await insertPromotion({ title: "Inactiva", active: false });
    expect((await site()).promotions.map((p) => p.title)).toEqual(["Vigente", "Sin fechas"]);
    const list = (await call(promotionsRoute.GET)).body.promotions!;
    expect(list).toHaveLength(5);
  });

  it("dates are Ecuador days with the end day included", async () => {
    const res = await call(promotionsRoute.POST, { method: "POST", body: { title: "Diciembre", startsOn: "2026-12-01", endsOn: "2026-12-31" } });
    expect(res.body.promotion).toMatchObject({ startsAt: Date.UTC(2026, 11, 1, 5), endsAt: Date.UTC(2027, 0, 1, 5) - 1 });
  });

  it("a stale edit gets 409; a partial edit that would reverse the window gets 422; neither writes", async () => {
    const created = (await call(promotionsRoute.POST, { method: "POST", body: { title: "Navidad", startsOn: "2026-12-20", endsOn: "2026-12-25" } })).body.promotion!;
    const first = await call(promotionRoute.PATCH, { method: "PATCH", id: created.id, body: { expectedUpdatedAt: created.updatedAt, title: "Navidad dulce" } });
    expect(first.status).toBe(200);
    const before = await t.db.select().from(promotions);
    const stale = await call(promotionRoute.PATCH, { method: "PATCH", id: created.id, body: { expectedUpdatedAt: created.updatedAt, title: "Otra" } });
    expect(stale.status).toBe(409);
    expect(stale.body.error?.code).toBe("PROMOTION_CHANGED");
    const reversed = await call(promotionRoute.PATCH, { method: "PATCH", id: created.id, body: { expectedUpdatedAt: first.body.promotion!.updatedAt, endsOn: "2026-12-01" } });
    expect(reversed.status).toBe(422);
    expect(await t.db.select().from(promotions)).toEqual(before);
  });

  it("refuses foreign pictures (422) and unknown ids (404)", async () => {
    expect((await call(promotionsRoute.POST, { method: "POST", body: { title: "X", imageUrl: "https://example.com/a.webp" } })).status).toBe(422);
    expect((await call(promotionRoute.GET, { id: 9999 })).status).toBe(404);
    expect((await call(promotionRoute.PATCH, { method: "PATCH", id: 9999, body: { expectedUpdatedAt: 1, active: false } })).status).toBe(404);
  });
});

describe("migration 0003_shop_info_city on a database with data", () => {
  it("adds a nullable city and keeps the existing row", async () => {
    const migrations = fileURLToPath(new URL("../../drizzle", import.meta.url));
    const dir = t.url.slice("file:".length).replace(/test\.db$/, "");
    const client = createClient({ url: `file:${join(dir, "mig.db")}` });
    try {
      for (const file of ["0000_init_schema.sql", "0001_append_only_triggers.sql", "0002_supplies_version.sql"]) {
        for (const statement of readFileSync(join(migrations, file), "utf8").split("--> statement-breakpoint")) if (statement.trim()) await client.execute(statement);
      }
      await client.execute("INSERT INTO shop_info (id, name, phone) VALUES (1, 'La Rosinelda', '(06) 264-0108')");
      await client.execute(readFileSync(join(migrations, "0003_shop_info_city.sql"), "utf8"));
      expect((await client.execute("SELECT name, phone, city FROM shop_info")).rows.map((r) => ({ ...r }))).toEqual([{ name: "La Rosinelda", phone: "(06) 264-0108", city: null }]);
    } finally {
      client.close();
    }
  });
});

describe("migration 0005_shop_info_featured_product on a database with data", () => {
  /** Applies the migrations before 0005 on a fresh file and returns its client. */
  async function upTo0004() {
    const migrations = fileURLToPath(new URL("../../drizzle", import.meta.url));
    const dir = t.url.slice("file:".length).replace(/test\.db$/, "");
    const client = createClient({ url: `file:${join(dir, `mig5-${Date.now()}.db`)}` });
    await client.execute("PRAGMA foreign_keys = ON");
    for (const file of ["0000_init_schema.sql", "0001_append_only_triggers.sql", "0002_supplies_version.sql", "0003_shop_info_city.sql", "0004_login_failures.sql"]) {
      for (const statement of readFileSync(join(migrations, file), "utf8").split("--> statement-breakpoint")) if (statement.trim()) await client.execute(statement);
    }
    const run = async () => {
      for (const statement of readFileSync(join(migrations, "0005_shop_info_featured_product.sql"), "utf8").split("--> statement-breakpoint")) if (statement.trim()) await client.execute(statement);
    };
    return { client, run };
  }

  it("points an existing row at the seeded Copa Frisky and keeps the rest of the row", async () => {
    const { client, run } = await upTo0004();
    try {
      await client.execute("INSERT INTO categories (id, name, slug) VALUES (1, 'Copas', 'copas'), (2, 'Otra', 'otra')");
      await client.execute("INSERT INTO products (id, category_id, name, price_cents) VALUES (1, 2, 'Copa Frisky', 100), (2, 1, 'Copa Frisky', 425)");
      await client.execute("INSERT INTO shop_info (id, name, phone, city) VALUES (1, 'La Rosinelda', '(06) 264-0108', 'Ibarra')");
      await run();
      const rows = (await client.execute("SELECT name, phone, city, featured_product_id FROM shop_info")).rows.map((r) => ({ ...r }));
      expect(rows).toEqual([{ name: "La Rosinelda", phone: "(06) 264-0108", city: "Ibarra", featured_product_id: 2 }]); // the one in «copas»
      await expect(client.execute("UPDATE shop_info SET featured_product_id = 999")).rejects.toThrow(/FOREIGN KEY/);
    } finally {
      client.close();
    }
  });

  it("leaves it null when the product does not exist (a fresh database, before the seed)", async () => {
    const { client, run } = await upTo0004();
    try {
      await client.execute("INSERT INTO shop_info (id, name) VALUES (1, 'La Rosinelda')");
      await run();
      expect((await client.execute("SELECT featured_product_id FROM shop_info")).rows[0].featured_product_id).toBeNull();
    } finally {
      client.close();
    }
  });
});

describe("ice cream builder (D-038)", () => {
  const builder = () => state.app!.site.builderMenu();
  const productByName = async (name: string) => (await t.db.select().from(products).where(eq(products.name, name)))[0];

  it("offers the seeded bases, flavours and extras with the prices stored in products", async () => {
    const menu = (await builder())!;
    expect(menu.bases.map((b) => b.name)).toEqual(["Cono simple", "Cono doble", "Cono triple", "Canasta de waffle", "Vaso de helado", "Copa de cristal"]);
    expect(menu.flavours).toHaveLength(8);
    for (const o of [...menu.bases, ...menu.flavours, ...menu.sauces, ...menu.toppings, ...menu.crowns, menu.cherry!]) {
      const row = await productByName(o.name);
      expect({ id: o.productId, price: o.priceCents }, o.name).toEqual({ id: row.id, price: row.priceCents });
    }
  });

  it("a price or an activation changed through the panel's route is the builder's on the next read", async () => {
    const doble = await productByName("Cono doble");
    expect((await call(productRoute.PATCH, { method: "PATCH", id: doble.id, body: { expectedVersion: doble.version, priceCents: 215 } })).status).toBe(200);
    const kiwi = await productByName("Kiwi picado");
    expect((await call(productRoute.PATCH, { method: "PATCH", id: kiwi.id, body: { expectedVersion: kiwi.version, active: false } })).status).toBe(200);
    const menu = (await builder())!;
    expect(menu.bases.find((b) => b.name === "Cono doble")!.priceCents).toBe(215);
    expect(menu.toppings.map((t) => t.name)).not.toContain("Kiwi picado");
  });

  it("a deactivated category takes its options away; without flavours there is no builder", async () => {
    const [toppings] = await t.db.select().from(categories).where(eq(categories.slug, "toppings"));
    expect((await call(categoryRoute.PATCH, { method: "PATCH", id: toppings.id, body: { active: false } })).status).toBe(200);
    const menu = (await builder())!;
    expect([menu.sauces, menu.toppings, menu.crowns, menu.cherry]).toEqual([[], [], [], null]);
    const [sabores] = await t.db.select().from(categories).where(eq(categories.slug, "sabores"));
    expect((await call(categoryRoute.PATCH, { method: "PATCH", id: sabores.id, body: { active: false } })).status).toBe(200);
    expect(await builder()).toBeNull();
  });
});

describe("migration 0006_shop_info_links_video on a database with data (D-037)", () => {
  /** Applies 0000–0005 on a fresh file; `run` applies 0006. */
  async function upTo0005() {
    const migrations = fileURLToPath(new URL("../../drizzle", import.meta.url));
    const dir = t.url.slice("file:".length).replace(/test\.db$/, "");
    const client = createClient({ url: `file:${join(dir, `mig6-${Date.now()}-${Math.random().toString(36).slice(2)}.db`)}` });
    await client.execute("PRAGMA foreign_keys = ON");
    const apply = async (file: string) => {
      for (const statement of readFileSync(join(migrations, file), "utf8").split("--> statement-breakpoint")) if (statement.trim()) await client.execute(statement);
    };
    for (const file of ["0000_init_schema.sql", "0001_append_only_triggers.sql", "0002_supplies_version.sql", "0003_shop_info_city.sql", "0004_login_failures.sql", "0005_shop_info_featured_product.sql"]) {
      await apply(file);
    }
    return { client, run: () => apply("0006_shop_info_links_video.sql") };
  }
  const row = async (client: ReturnType<typeof createClient>) => ({ ...(await client.execute("SELECT * FROM shop_info")).rows[0] });

  it("fills the real links on the seeded row, moves the token, adds empty video columns and keeps the obsolete number column", async () => {
    const { client, run } = await upTo0005();
    try {
      await client.execute({ sql: "INSERT INTO shop_info (id, name, phone, facebook_url, updated_at) VALUES (1, 'La Rosinelda', '(06) 264-0108', ?, 1000)", args: [LEGACY_FACEBOOK_URL] });
      await run();
      const after = await row(client);
      expect(after).toMatchObject({
        name: "La Rosinelda",
        phone: "(06) 264-0108",
        facebook_url: SHOP_LINKS.facebookUrl,
        instagram_url: SHOP_LINKS.instagramUrl,
        whatsapp_url: SHOP_LINKS.whatsappUrl,
        video_mp4_url: null,
        video_webm_url: null,
        video_poster_url: null,
      });
      // Additive only (D-037): v1.0.0 still reads and writes `whatsapp` until the deploy.
      expect(after).toHaveProperty("whatsapp", null);
      expect(Number(after.updated_at)).toBeGreaterThan(1000);
    } finally {
      client.close();
    }
  });

  it("keeps links set in the panel and turns a typed WhatsApp number into its wa.me link", async () => {
    const { client, run } = await upTo0005();
    try {
      await client.execute(
        "INSERT INTO shop_info (id, name, whatsapp, facebook_url, instagram_url) VALUES (1, 'La Rosinelda', '+593 (99) 123-4567', 'https://www.facebook.com/propia', 'https://www.instagram.com/propia')",
      );
      await run();
      expect(await row(client)).toMatchObject({
        whatsapp: "+593 (99) 123-4567", // left as v1.0.0 wrote it
        whatsapp_url: "https://wa.me/593991234567",
        facebook_url: "https://www.facebook.com/propia",
        instagram_url: "https://www.instagram.com/propia",
      });
    } finally {
      client.close();
    }
  });

  it("is a no-op on data in a fresh database (no row yet: the seed creates it) and only adds columns", async () => {
    const { client, run } = await upTo0005();
    try {
      await run();
      expect((await client.execute("SELECT count(*) AS n FROM shop_info")).rows[0].n).toBe(0);
      const columns = (await client.execute("PRAGMA table_info(shop_info)")).rows.map((r) => r.name);
      expect(columns).toEqual(expect.arrayContaining(["whatsapp_url", "video_mp4_url", "video_webm_url", "video_poster_url"]));
      expect(columns).toContain("whatsapp"); // obsolete, dropped after the release
      // The released app (v1.0.0) keeps working on the migrated table: its write of the number column succeeds.
      await client.execute("INSERT INTO shop_info (id, name, whatsapp) VALUES (1, 'La Rosinelda', '0992579079')");
      expect((await client.execute("SELECT whatsapp FROM shop_info")).rows[0].whatsapp).toBe("0992579079");
    } finally {
      client.close();
    }
  });
});

describe("migration 0007_shop_info_drop_whatsapp on a database with data (D-038)", () => {
  /** Applies 0000–0006 on a fresh file; `run` applies 0007. */
  async function upTo0006() {
    const migrations = fileURLToPath(new URL("../../drizzle", import.meta.url));
    const dir = t.url.slice("file:".length).replace(/test\.db$/, "");
    const client = createClient({ url: `file:${join(dir, `mig7-${Date.now()}-${Math.random().toString(36).slice(2)}.db`)}` });
    await client.execute("PRAGMA foreign_keys = ON");
    const apply = async (file: string) => {
      for (const statement of readFileSync(join(migrations, file), "utf8").split("--> statement-breakpoint")) if (statement.trim()) await client.execute(statement);
    };
    const before = [
      "0000_init_schema.sql",
      "0001_append_only_triggers.sql",
      "0002_supplies_version.sql",
      "0003_shop_info_city.sql",
      "0004_login_failures.sql",
      "0005_shop_info_featured_product.sql",
      "0006_shop_info_links_video.sql",
    ];
    for (const file of before) await apply(file);
    return { client, run: () => apply("0007_shop_info_drop_whatsapp.sql") };
  }
  const columns = async (client: ReturnType<typeof createClient>) =>
    (await client.execute("PRAGMA table_info(shop_info)")).rows.map((r) => String(r.name));
  const count = async (client: ReturnType<typeof createClient>, table: string) =>
    Number((await client.execute(`SELECT count(*) AS n FROM "${table}"`)).rows[0].n);

  it("drops only the obsolete number column: every other value, the token and the other tables stay as they were", async () => {
    const { client, run } = await upTo0006();
    try {
      await client.execute("INSERT INTO categories (id, name, slug) VALUES (1, 'Copas', 'copas')");
      await client.execute("INSERT INTO products (id, category_id, name, price_cents) VALUES (1, 1, 'Copa Frisky', 425)");
      await client.execute("INSERT INTO promotions (title) VALUES ('Promo')");
      await client.execute({
        sql: `INSERT INTO shop_info (id, name, tagline, about, address, city, phone, whatsapp, whatsapp_url, email, opening_hours,
              instagram_url, facebook_url, tiktok_url, hero_image_url, featured_product_id, video_mp4_url, video_webm_url, video_poster_url, updated_at)
              VALUES (1, 'La Rosinelda', 'Frase', 'Sobre', 'Calle 1', 'Ibarra', '(06) 264-0108', '0992579079', ?, NULL, '09:00–19:00',
              ?, ?, NULL, 'https://h/hero.webp', 1, 'https://h/v.mp4', 'https://h/v.webm', 'https://h/p.webp', 4242)`,
        args: [SHOP_LINKS.whatsappUrl, SHOP_LINKS.instagramUrl, SHOP_LINKS.facebookUrl],
      });
      const cols = await columns(client);
      const { whatsapp, ...kept } = { ...(await client.execute("SELECT * FROM shop_info")).rows[0] };
      expect(whatsapp).toBe("0992579079");

      await run();

      expect(await columns(client)).toEqual(cols.filter((c) => c !== "whatsapp"));
      expect([cols.length, (await columns(client)).length]).toEqual([21, 20]);
      expect({ ...(await client.execute("SELECT * FROM shop_info")).rows[0] }).toEqual(kept); // updated_at 4242 included: nothing else moved
      expect([await count(client, "shop_info"), await count(client, "products"), await count(client, "promotions")]).toEqual([1, 1, 1]);
      // The constraints of the rebuilt-in-place table still hold.
      await expect(client.execute("UPDATE shop_info SET featured_product_id = 999 WHERE id = 1")).rejects.toThrow(/FOREIGN KEY constraint failed/);
      await expect(client.execute("UPDATE shop_info SET name = '  ' WHERE id = 1")).rejects.toThrow(/CHECK constraint failed/);
      await expect(client.execute("INSERT INTO shop_info (id, name) VALUES (2, 'Otra')")).rejects.toThrow(/CHECK constraint failed/);
      await expect(client.execute("SELECT whatsapp FROM shop_info")).rejects.toThrow(/no such column/);
    } finally {
      client.close();
    }
  });

  it("is a no-op on data in a fresh database and leaves the table usable by the current code", async () => {
    const { client, run } = await upTo0006();
    try {
      await run();
      expect(await count(client, "shop_info")).toBe(0);
      expect(await columns(client)).not.toContain("whatsapp");
      expect(await columns(client)).toEqual(expect.arrayContaining(["whatsapp_url", "video_mp4_url", "featured_product_id"]));
      await client.execute({ sql: "INSERT INTO shop_info (id, name, whatsapp_url) VALUES (1, 'La Rosinelda', ?)", args: [SHOP_LINKS.whatsappUrl] });
      expect((await client.execute("SELECT whatsapp_url FROM shop_info")).rows[0].whatsapp_url).toBe(SHOP_LINKS.whatsappUrl);
    } finally {
      client.close();
    }
  });

  it("the migrated test database (every migration) has no whatsapp column and the app reads and saves the row", async () => {
    const cols = (await t.client.execute("PRAGMA table_info(shop_info)")).rows.map((r) => String(r.name));
    expect(cols).not.toContain("whatsapp");
    const res = await call(shopInfoRoute.PUT, { method: "PUT", body: await shopBody({ tagline: "Tras 0007" }) });
    expect(res.status).toBe(200);
    expect((await site()).shop.tagline).toBe("Tras 0007");
  });
});
