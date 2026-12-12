import { fileURLToPath } from "node:url";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { categories, products, settings } from "@/db/schema";
import { fileSeedAssets, runSeed, seedConfigFromEnv } from "@/db/seed";
import { CatalogService } from "@/modules/catalog/application/catalog-service";
import type { CatalogRepository, Category, Product } from "@/modules/catalog/application/ports";
import type { Settings } from "@/modules/settings/application/settings-service";
import { DrizzleCatalogRepository } from "@/modules/catalog/infrastructure/drizzle-catalog-repository";
import { ScryptPasswordHasher } from "@/modules/auth/infrastructure/scrypt-password-hasher";
import { createContainer, type Container } from "@/shared/container";
import { FakeImageStorage } from "@/shared/images/adapters";
import { MAX_IMAGE_BYTES } from "@/shared/images/image-file";
import { createTestDatabase, type TestDatabase } from "./helpers/test-db";

// The real route.ts modules, with only the two process-wide lookups replaced:
// the DAL reads the token from `state` instead of Next's cookies(), and the
// container is the test one. Guards, handleRoute, DTOs and use cases are real.
const state = vi.hoisted(() => ({ app: null as Container | null, token: undefined as string | undefined }));
vi.mock("@/shared/container", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/container")>()),
  getContainer: () => state.app!,
}));
vi.mock("@/shared/auth/dal", async () => {
  const { createAuthGuard } = await import("@/shared/auth/guard");
  return createAuthGuard(async () => state.token, (token) => state.app!.auth.resolveSession(token));
});

const categoriesRoute = await import("@/app/api/catalog/categories/route");
const categoryRoute = await import("@/app/api/catalog/categories/[id]/route");
const productsRoute = await import("@/app/api/catalog/products/route");
const productRoute = await import("@/app/api/catalog/products/[id]/route");
const imagesRoute = await import("@/app/api/catalog/images/route");
const settingsRoute = await import("@/app/api/settings/route");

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
  state.token = tokens.admin;
});
afterEach(() => {
  state.token = undefined;
  t.close();
});

type Handler = (request: Request, context: never) => Promise<Response>;
/** JSON bodies the routes under test return. */
type ApiBody = {
  error?: { code: string; message: string };
  product?: Product;
  products?: Product[];
  category?: Category;
  settings?: Settings;
  url?: string;
};
const URL_BASE = "http://localhost/api";

/** Calls a route handler as `as` with an optional JSON body and `[id]` param. */
async function call(
  handler: Handler,
  { as = "admin", method = "GET", path = "/x", body, id }: { as?: "admin" | "cashier" | "anon"; method?: string; path?: string; body?: unknown; id?: number | string } = {},
) {
  state.token = as === "anon" ? undefined : tokens[as];
  const init: RequestInit = { method };
  if (body !== undefined) {
    init.body = typeof body === "string" ? body : JSON.stringify(body);
    init.headers = { "content-type": "application/json" };
  }
  const context = { params: Promise.resolve({ id: String(id ?? 0) }) } as never;
  const res = await handler(new Request(`${URL_BASE}${path}`, init), context);
  return { status: res.status, body: (await res.json()) as ApiBody };
}

/** Multipart upload of `data` to the images route. */
async function upload(data: Uint8Array, as: "admin" | "cashier" = "admin", headers?: Record<string, string>) {
  state.token = tokens[as];
  const form = new FormData();
  form.set("file", new Blob([Buffer.from(data)]), "foto.png");
  const res = await imagesRoute.POST(new Request(`${URL_BASE}/catalog/images`, { method: "POST", body: form, headers }), {} as never);
  return { status: res.status, body: (await res.json()) as ApiBody };
}

const copasId = async () => (await t.db.select({ id: categories.id }).from(categories).where(eq(categories.slug, "copas")))[0].id;
const productByName = async (name: string) => (await t.db.select().from(products).where(eq(products.name, name)))[0];

describe("authorisation matrix of the catalogue and settings routes (D-020)", () => {
  const manage: [string, Handler, string, unknown?][] = [
    ["POST /catalog/categories", categoriesRoute.POST, "POST", { name: "Nueva" }],
    ["PATCH /catalog/categories/:id", categoryRoute.PATCH, "PATCH", { active: false }],
    ["POST /catalog/products", productsRoute.POST, "POST", { name: "Nuevo", categoryId: 1, priceCents: 100 }],
    ["PATCH /catalog/products/:id", productRoute.PATCH, "PATCH", { expectedVersion: 1, priceCents: 999 }],
    ["PUT /settings", settingsRoute.PUT, "PUT", { ivaRateBp: 1200, expectedVersion: 1 }],
  ];

  it.each(manage)("%s: 401 anonymous, 403 cashier (nothing written), 2xx admin", async (_name, handler, method, body) => {
    const before = { products: await t.db.select().from(products), categories: await t.db.select().from(categories), settings: await t.db.select().from(settings) };
    expect((await call(handler, { as: "anon", method, body, id: 1 })).status).toBe(401);
    const denied = await call(handler, { as: "cashier", method, body, id: 1 });
    expect(denied).toEqual({ status: 403, body: { error: { code: "FORBIDDEN", message: expect.any(String) } } });
    expect({ products: await t.db.select().from(products), categories: await t.db.select().from(categories), settings: await t.db.select().from(settings) }).toEqual(before);
    expect((await call(handler, { as: "admin", method, body, id: 1 })).status).toBeLessThan(300);
  });

  it("image upload: 403 for the cashier, nothing stored", async () => {
    const before = images.files.size;
    expect((await upload(PNG, "cashier")).status).toBe(403);
    expect(images.files.size).toBe(before);
  });

  it("reads: the cashier sees sellable products, categories and settings, but not the full admin list", async () => {
    expect((await call(productsRoute.GET, { as: "cashier", path: "/catalog/products" })).status).toBe(200);
    expect((await call(productRoute.GET, { as: "cashier", id: 1 })).status).toBe(200);
    expect((await call(categoriesRoute.GET, { as: "cashier" })).status).toBe(200);
    expect((await call(settingsRoute.GET, { as: "cashier" })).status).toBe(200);
    expect((await call(productsRoute.GET, { as: "cashier", path: "/catalog/products?scope=all" })).status).toBe(403);
    expect((await call(productsRoute.GET, { as: "anon", path: "/catalog/products" })).status).toBe(401);
    expect((await call(settingsRoute.GET, { as: "anon" })).status).toBe(401);
  });

  it("there is no DELETE on products or categories (no physical deletion)", () => {
    expect("DELETE" in productRoute).toBe(false);
    expect("DELETE" in categoryRoute).toBe(false);
  });
});

describe("products through the unit of work (M1)", () => {
  it("create → edit price → deactivate → reactivate, each visible at once in the POS list", async () => {
    const categoryId = await copasId();
    const created = await call(productsRoute.POST, { method: "POST", body: { name: "Copa Prueba", categoryId, priceCents: 300, description: "Para la prueba" } });
    expect(created.status).toBe(201);
    expect(created.body.product).toMatchObject({ name: "Copa Prueba", priceCents: 300, active: true, version: 1, categoryName: "Copas", imageUrl: null });
    const id = created.body.product!.id;

    const sellable = async () =>
      ((await call(productsRoute.GET, { as: "cashier", path: "/catalog/products" })).body.products!).find((p) => p.id === id);
    expect((await sellable())?.priceCents).toBe(300);

    const priced = await call(productRoute.PATCH, { method: "PATCH", id, body: { expectedVersion: 1, priceCents: 325 } });
    expect(priced.body.product).toMatchObject({ priceCents: 325, version: 2 });
    expect((await sellable())?.priceCents).toBe(325); // no cache between the write and the next read

    const off = await call(productRoute.PATCH, { method: "PATCH", id, body: { expectedVersion: 2, active: false } });
    expect(off.body.product).toMatchObject({ active: false, version: 3 });
    expect(await sellable()).toBeUndefined();
    const all = (await call(productsRoute.GET, { path: "/catalog/products?scope=all" })).body.products!;
    expect(all.some((p) => p.id === id)).toBe(true); // deactivated, not deleted

    const on = await call(productRoute.PATCH, { method: "PATCH", id, body: { expectedVersion: 3, active: true } });
    expect(on.body.product).toMatchObject({ active: true, version: 4 });
    expect(await sellable()).toBeDefined();
  });

  it("description and image edits do not bump the version; a no-op edit writes nothing", async () => {
    const before = await productByName("Copa Mix");
    const { url } = (await upload(PNG)).body as { url: string };
    const edited = await call(productRoute.PATCH, { method: "PATCH", id: before.id, body: { expectedVersion: before.version, description: "Nueva", imageUrl: url } });
    expect(edited.body.product).toMatchObject({ description: "Nueva", imageUrl: url, version: before.version });

    const unchanged = await productByName("Copa Mix");
    const noop = await call(productRoute.PATCH, { method: "PATCH", id: before.id, body: { expectedVersion: before.version, priceCents: unchanged.priceCents } });
    expect(noop.status).toBe(200);
    expect(await productByName("Copa Mix")).toEqual(unchanged); // updated_at untouched too
  });

  it("a stale expectedVersion is a 409 and changes nothing", async () => {
    const p = await productByName("Copa Mix");
    await call(productRoute.PATCH, { method: "PATCH", id: p.id, body: { expectedVersion: p.version, priceCents: p.priceCents + 10 } });
    const stale = await call(productRoute.PATCH, { method: "PATCH", id: p.id, body: { expectedVersion: p.version, priceCents: 1 } });
    expect(stale).toMatchObject({ status: 409, body: { error: { code: "PRODUCT_CHANGED" } } });
    expect((await productByName("Copa Mix")).priceCents).toBe(p.priceCents + 10);
  });

  it("two concurrent edits from the same version: exactly one wins", async () => {
    const p = await productByName("Copa Amor");
    const results = await Promise.all(
      [500, 600].map((priceCents) => call(productRoute.PATCH, { method: "PATCH", id: p.id, body: { expectedVersion: p.version, priceCents } })),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const winner = results.find((r) => r.status === 200)!.body.product!.priceCents;
    expect(await productByName("Copa Amor")).toMatchObject({ priceCents: winner, version: p.version + 1 });
  });

  it.each([
    ["duplicate name in the category (any case)", { name: "copa mix" }, 409, "PRODUCT_NAME_TAKEN"],
    ["unknown category", { categoryId: 9999 }, 422, "CATEGORY_NOT_FOUND"],
    ["image from a foreign host", { imageUrl: "https://evil.test/x.png" }, 422, "VALIDATION_FAILED"],
    ["negative price", { priceCents: -5 }, 422, "VALIDATION_FAILED"],
    ["unknown field", { stock: 3 }, 422, "VALIDATION_FAILED"],
  ])("create rejects %s", async (_label, override, status, code) => {
    const before = await t.db.$count(products);
    const res = await call(productsRoute.POST, { method: "POST", body: { name: "Otra", categoryId: await copasId(), priceCents: 100, ...override } });
    expect(res).toMatchObject({ status, body: { error: { code } } });
    expect(await t.db.$count(products)).toBe(before);
  });

  it("moving a product onto a name taken in the target category is a 409", async () => {
    const mix = await productByName("Copa Mix");
    const banana = await productByName("Banana Split");
    const res = await call(productRoute.PATCH, { method: "PATCH", id: banana.id, body: { expectedVersion: banana.version, name: mix.name } });
    expect(res).toMatchObject({ status: 409, body: { error: { code: "PRODUCT_NAME_TAKEN" } } });
  });

  it("404 for unknown or malformed ids, 400 for broken JSON", async () => {
    expect((await call(productRoute.GET, { id: 9999 })).status).toBe(404);
    expect((await call(productRoute.PATCH, { method: "PATCH", id: "abc", body: { expectedVersion: 1, priceCents: 1 } })).status).toBe(404);
    expect((await call(productsRoute.POST, { method: "POST", body: "{nope" })).status).toBe(400);
  });

  it("a failure in the middle of the transaction rolls the edit back", async () => {
    // Repository that fails right after the UPDATE ran inside the transaction.
    const failing = (executor: ConstructorParameters<typeof DrizzleCatalogRepository>[0]): CatalogRepository => {
      const real = new DrizzleCatalogRepository(executor);
      return Object.assign(Object.create(real) as CatalogRepository, {
        updateProduct: async (...args: Parameters<CatalogRepository["updateProduct"]>) => {
          await real.updateProduct(...args);
          throw new Error("fallo inyectado tras el UPDATE");
        },
      });
    };
    const service = new CatalogService({ db: t.db, uow: state.app!.uow, images, repository: failing });
    const p = await productByName("Copa Payaso");
    await expect(service.updateProduct(p.id, { expectedVersion: p.version, priceCents: 1 })).rejects.toThrow("fallo inyectado");
    expect(await productByName("Copa Payaso")).toEqual(p);
  });
});

describe("categories", () => {
  it("creates with a slug, rejects duplicates, and deactivating hides its products from the POS only", async () => {
    const created = await call(categoriesRoute.POST, { method: "POST", body: { name: "Malteadas Frías", sortOrder: 75 } });
    expect(created).toMatchObject({ status: 201, body: { category: { name: "Malteadas Frías", slug: "malteadas-frias", active: true } } });
    expect((await call(categoriesRoute.POST, { method: "POST", body: { name: "malteadas frías" } })).status).toBe(409);
    expect((await call(categoriesRoute.POST, { method: "POST", body: { name: "¡¡!!" } })).status).toBe(422);

    const copas = await copasId();
    const off = await call(categoryRoute.PATCH, { method: "PATCH", id: copas, body: { active: false } });
    expect(off.body.category).toMatchObject({ slug: "copas", active: false });
    const sellable = (await call(productsRoute.GET, { as: "cashier" })).body.products!;
    expect(sellable.some((p) => p.categoryId === copas)).toBe(false);
    expect((await productByName("Copa Mix")).active).toBe(true); // products keep their own flag

    const renamed = await call(categoryRoute.PATCH, { method: "PATCH", id: copas, body: { name: "Copas de helado" } });
    expect(renamed.body.category).toMatchObject({ name: "Copas de helado", slug: "copas" }); // slug is stable
    expect((await call(categoryRoute.PATCH, { method: "PATCH", id: copas, body: { name: "Bebidas" } })).status).toBe(409);
    expect((await call(categoryRoute.PATCH, { method: "PATCH", id: 9999, body: { active: true } })).status).toBe(404);
  });
});

describe("image uploads (R6)", () => {
  it("stores a valid image under a fresh name and returns its URL", async () => {
    const res = await upload(PNG);
    expect(res.status).toBe(201);
    expect(res.body.url).toMatch(/^https:\/\/images\.fake\.test\/catalog\/uploads\/[0-9a-f-]{36}\.png$/);
    expect(images.files.get(res.body.url!.slice(FakeImageStorage.BASE_URL.length))?.contentType).toBe("image/png");
  });

  it("rejects other types and oversized files without storing anything", async () => {
    const before = images.files.size;
    expect(await upload(new TextEncoder().encode("GIF89a...."))).toMatchObject({ status: 422, body: { error: { code: "IMAGE_TYPE_NOT_ALLOWED" } } });
    const big = new Uint8Array(MAX_IMAGE_BYTES + 1);
    big.set(PNG);
    expect(await upload(big)).toMatchObject({ status: 422, body: { error: { code: "IMAGE_TOO_LARGE" } } });
    expect(images.files.size).toBe(before);
  });

  it("refuses a body declared too large before reading it", async () => {
    const res = await upload(PNG, "admin", { "content-length": String(MAX_IMAGE_BYTES * 2) });
    expect(res).toMatchObject({ status: 422, body: { error: { code: "IMAGE_TOO_LARGE" } } });
  });

  it("a request without the file field is a 422", async () => {
    state.token = tokens.admin;
    const res = await imagesRoute.POST(new Request(`${URL_BASE}/catalog/images`, { method: "POST", body: new FormData() }), {} as never);
    expect(res.status).toBe(422);
  });
});

describe("IVA settings (R5)", () => {
  it("starts at 15 % and the admin changes it with a version bump and author", async () => {
    expect((await call(settingsRoute.GET, { as: "cashier" })).body.settings).toMatchObject({ ivaRateBp: 1500, version: 1 });
    const res = await call(settingsRoute.PUT, { method: "PUT", body: { ivaRateBp: 1200, expectedVersion: 1 } });
    expect(res.body.settings).toMatchObject({ ivaRateBp: 1200, version: 2 });
    const [row] = await t.db.select().from(settings);
    const [admin] = await state.app!.db.query.users.findMany({ where: (u, { eq: is }) => is(u.role, "ADMIN") });
    expect(row).toMatchObject({ ivaRateBp: 1200, version: 2, updatedBy: admin.id });
    expect((await call(settingsRoute.GET, { as: "cashier" })).body.settings!.ivaRateBp).toBe(1200);
  });

  it("saving the same rate keeps the version; a stale version is a 409; invalid rates are rejected", async () => {
    expect((await call(settingsRoute.PUT, { method: "PUT", body: { ivaRateBp: 1500, expectedVersion: 1 } })).body.settings!.version).toBe(1);
    await call(settingsRoute.PUT, { method: "PUT", body: { ivaRateBp: 0, expectedVersion: 1 } });
    expect(await call(settingsRoute.PUT, { method: "PUT", body: { ivaRateBp: 1200, expectedVersion: 1 } })).toMatchObject({
      status: 409,
      body: { error: { code: "SETTINGS_CHANGED" } },
    });
    for (const ivaRateBp of [-1, 10_001, 12.5]) {
      expect((await call(settingsRoute.PUT, { method: "PUT", body: { ivaRateBp, expectedVersion: 2 } })).status).toBe(422);
    }
    expect((await t.db.select().from(settings))[0]).toMatchObject({ ivaRateBp: 0, version: 2 });
  });
});
