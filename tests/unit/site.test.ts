import { describe, expect, it } from "vitest";
import { DEMO_ABOUT, DEMO_PROMOTIONS, FEATURED_PRODUCT_SEED, HERO_IMAGE_ID, SHOP_INFO_FILLABLE, SHOP_INFO_SEED, SHOP_LINKS, SITE_VIDEO_SEED } from "@/db/seed-site";
import { CATALOG_SEED } from "@/db/seed-catalog";
import { CreatePromotionSchema, UpdatePromotionSchema } from "@/modules/promotions/application/promotions.dto";
import { boundToDay, promotionStatus, windowEndMs, windowStartMs } from "@/modules/promotions/domain/promotion";
import { UpdateShopInfoSchema } from "@/modules/site/application/site.dto";
import { groupMenu, pickFeatured, pickHighlights, promotionPictures } from "@/modules/site/domain/menu";
import { buildIceCreamShopJsonLd, hasContact, isUrlOnHost, serializeJsonLd, SOCIAL_HOSTS, telHref, type ShopInfoFields } from "@/modules/site/domain/shop-info";

const EMPTY: ShopInfoFields = {
  name: "La Rosinelda",
  tagline: null,
  about: null,
  address: null,
  city: null,
  phone: null,
  whatsappUrl: null,
  email: null,
  openingHours: null,
  instagramUrl: null,
  facebookUrl: null,
  tiktokUrl: null,
  heroImageUrl: null,
  featuredProductId: null,
};

describe("IceCreamShop JSON-LD (D-031)", () => {
  it("with only a name it carries only the name and URL: null fields are omitted, never guessed", () => {
    expect(buildIceCreamShopJsonLd(EMPTY, "https://larosinelda.vercel.app/")).toEqual({
      "@context": "https://schema.org",
      "@type": "IceCreamShop",
      name: "La Rosinelda",
      url: "https://larosinelda.vercel.app/",
    });
  });

  it("with the seeded data: about, address, phone and the networks (not WhatsApp); no opening hours (free text), no country or coordinates", () => {
    const jsonLd = buildIceCreamShopJsonLd({ ...SHOP_INFO_SEED, heroImageUrl: "/uploads/site/seed/copa-frisky.webp", featuredProductId: 7 }, "https://larosinelda.vercel.app/");
    expect(jsonLd).toEqual({
      "@context": "https://schema.org",
      "@type": "IceCreamShop",
      name: "La Rosinelda",
      url: "https://larosinelda.vercel.app/",
      description: DEMO_ABOUT,
      image: "https://larosinelda.vercel.app/uploads/site/seed/copa-frisky.webp",
      telephone: "(06) 264-0108",
      address: { "@type": "PostalAddress", streetAddress: "Bartolomé García 345 y Av. Teodoro Gómez, Ibarra", addressLocality: "Ibarra" },
      sameAs: ["https://www.instagram.com/rosinelda_ec", "https://www.facebook.com/rosineldaec"],
    });
  });

  it("serialises without a raw `<`, so a value cannot close the script tag", () => {
    const out = serializeJsonLd(buildIceCreamShopJsonLd({ ...EMPTY, about: "</script><script>alert(1)</script>" }, "https://x.test/"));
    expect(out).not.toContain("<");
    expect(JSON.parse(out).description).toBe("</script><script>alert(1)</script>");
  });
});

describe("seeded shop information (D-031, D-037: real contact data, demo texts marked)", () => {
  it("has the real address, phone and networks, the demo «about», and null only where nothing real exists", () => {
    expect(SHOP_INFO_SEED).toEqual({
      name: "La Rosinelda",
      tagline: "Heladería, cafetería y frutería en Ibarra desde 1988",
      about: DEMO_ABOUT,
      address: "Bartolomé García 345 y Av. Teodoro Gómez, Ibarra",
      city: "Ibarra",
      phone: "(06) 264-0108",
      whatsappUrl: "https://wa.me/593992579079?text=Hola%2C%20Rosinelda",
      email: null,
      openingHours: "Abierto todos los días de 09:00 a 19:00",
      instagramUrl: "https://www.instagram.com/rosinelda_ec",
      facebookUrl: "https://www.facebook.com/rosineldaec",
      tiktokUrl: null,
    });
    // D-035: the hero is the clean Copa Frisky photo, named with its live price from the catalogue.
    expect(HERO_IMAGE_ID).toBe("products/copa-frisky/p1145865");
    expect(FEATURED_PRODUCT_SEED).toEqual({ categorySlug: "copas", name: "Copa Frisky" });
  });
});

describe("seeded demo content and video (D-037)", () => {
  it("the real links pass the panel's own host rule", () => {
    for (const key of ["facebookUrl", "instagramUrl", "whatsappUrl"] as const) expect(isUrlOnHost(SHOP_LINKS[key], SOCIAL_HOSTS[key]), key).toBe(true);
  });

  it("fills only fields with a real or demo value: never email or TikTok", () => {
    for (const key of SHOP_INFO_FILLABLE) expect(SHOP_INFO_SEED[key], key).not.toBeNull();
    expect(SHOP_INFO_FILLABLE).not.toContain("email");
    expect(SHOP_INFO_FILLABLE).not.toContain("tiktokUrl");
  });

  it("every demo promotion says it is a demo, and every seeded product has a description", () => {
    for (const p of DEMO_PROMOTIONS) expect(p.description, p.title).toMatch(/demostración\.$/);
    for (const category of CATALOG_SEED) for (const p of category.products) expect(p.description, p.name).toBeTruthy();
  });

  it("the video is uploaded under site/seed/ as MP4, WebM and a WebP poster", () => {
    expect(Object.values(SITE_VIDEO_SEED).map((v) => [v.pathname, v.contentType])).toEqual([
      ["site/seed/presentacion-720.mp4", "video/mp4"],
      ["site/seed/presentacion-720.webm", "video/webm"],
      ["site/seed/presentacion-poster.webp", "image/webp"],
    ]);
  });
});

describe("contact helpers", () => {
  it("builds tel: links from what the shop typed", () => {
    expect(telHref("(06) 264-0108")).toBe("tel:062640108");
    expect(telHref("+593 6 264 0108")).toBe("tel:+59362640108");
  });

  it("accepts social links only over https on the network's own host", () => {
    expect(isUrlOnHost("https://www.facebook.com/rosineldaec/", ["facebook.com"])).toBe(true);
    expect(isUrlOnHost("http://www.facebook.com/x", ["facebook.com"])).toBe(false);
    expect(isUrlOnHost("https://facebook.com.evil.test/x", ["facebook.com"])).toBe(false);
    expect(isUrlOnHost("https://notfacebook.com/x", ["facebook.com"])).toBe(false);
    expect(isUrlOnHost("not a url", ["facebook.com"])).toBe(false);
    expect(isUrlOnHost("https://wa.me/593992579079?text=Hola%2C%20Rosinelda", ["wa.me"])).toBe(true);
  });

  it.each([
    ["credentials before the host", "https://facebook.com@evil.test/x"],
    ["a user on the real host", "https://user:pw@www.facebook.com/x"],
    ["an explicit port", "https://www.facebook.com:8443/x"],
    ["javascript:", "javascript:alert(1)//facebook.com"],
    ["a data: URL", "data:text/html,facebook.com"],
    ["a protocol-relative URL", "//www.facebook.com/x"],
  ])("refuses %s", (_label, url) => {
    expect(isUrlOnHost(url, ["facebook.com"])).toBe(false);
  });

  it("knows when the contact section has nothing to show", () => {
    expect(hasContact(EMPTY)).toBe(false);
    expect(hasContact({ ...EMPTY, city: "Ibarra" })).toBe(true);
  });
});

describe("public menu", () => {
  it("groups products by category in the order they arrive", () => {
    const p = (id: number, categoryId: number, categoryName: string) => ({ id, name: `P${id}`, description: null, priceCents: 100 * id, imageUrl: null, categoryId, categoryName });
    expect(groupMenu([p(1, 2, "Copas"), p(2, 2, "Copas"), p(3, 1, "Bebidas")])).toEqual([
      { categoryId: 2, categoryName: "Copas", products: [expect.objectContaining({ id: 1 }), expect.objectContaining({ id: 2 })] },
      { categoryId: 1, categoryName: "Bebidas", products: [expect.objectContaining({ id: 3 })] },
    ]);
    expect(groupMenu([])).toEqual([]);
  });
});

describe("promotion window (Ecuador days, both included)", () => {
  // 2026-12-01 00:00 in Ecuador is 05:00 UTC.
  const start = Date.UTC(2026, 11, 1, 5);
  const end = Date.UTC(2026, 11, 2, 5) - 1;

  it("maps days to the first and last millisecond, and back", () => {
    expect(windowStartMs("2026-12-01")).toBe(start);
    expect(windowEndMs("2026-12-01")).toBe(end);
    expect(boundToDay(start)).toBe("2026-12-01");
    expect(boundToDay(end)).toBe("2026-12-01");
    expect(windowStartMs(null)).toBeNull();
    expect(boundToDay(null)).toBeNull();
  });

  it("is live from its first to its last millisecond, and never while inactive", () => {
    const p = { active: true, startsAt: start, endsAt: end };
    expect(promotionStatus(p, start - 1)).toBe("SCHEDULED");
    expect(promotionStatus(p, start)).toBe("LIVE");
    expect(promotionStatus(p, end)).toBe("LIVE");
    expect(promotionStatus(p, end + 1)).toBe("ENDED");
    expect(promotionStatus({ ...p, active: false }, start)).toBe("INACTIVE");
    expect(promotionStatus({ active: true, startsAt: null, endsAt: null }, 0)).toBe("LIVE");
  });
});

describe("promotion DTOs (T3)", () => {
  it("normalises the title, turns blanks into null and rejects unknown fields", () => {
    expect(CreatePromotionSchema.parse({ title: "  2x1   en copas ", description: "  ", startsOn: "", endsOn: "2026-12-31" })).toEqual({
      title: "2x1 en copas",
      description: null,
      startsOn: null,
      endsOn: "2026-12-31",
    });
    expect(CreatePromotionSchema.safeParse({ title: "x", price: 1 }).success).toBe(false);
    expect(CreatePromotionSchema.safeParse({ title: "   " }).success).toBe(false);
  });

  it("rejects impossible dates and an end before the start", () => {
    expect(CreatePromotionSchema.safeParse({ title: "x", startsOn: "2026-02-30" }).success).toBe(false);
    const reversed = CreatePromotionSchema.safeParse({ title: "x", startsOn: "2026-12-10", endsOn: "2026-12-09" });
    expect(reversed.success).toBe(false);
    expect(reversed.error?.issues[0].path).toEqual(["endsOn"]);
    expect(CreatePromotionSchema.safeParse({ title: "x", startsOn: "2026-12-10", endsOn: "2026-12-10" }).success).toBe(true);
  });

  it("an update needs the token and at least one change", () => {
    expect(UpdatePromotionSchema.safeParse({ active: false }).success).toBe(false);
    expect(UpdatePromotionSchema.safeParse({ expectedUpdatedAt: 1 }).success).toBe(false);
    expect(UpdatePromotionSchema.parse({ expectedUpdatedAt: 1, active: false })).toEqual({ expectedUpdatedAt: 1, active: false });
  });
});

describe("shop information DTO (T3)", () => {
  const valid = { expectedUpdatedAt: 1, ...SHOP_INFO_SEED, heroImageUrl: null, featuredProductId: null };

  it("accepts the seeded data and turns blank fields into null", () => {
    expect(UpdateShopInfoSchema.parse({ ...valid, tagline: "   ", phone: "", whatsappUrl: " " })).toMatchObject({ tagline: null, phone: null, whatsappUrl: null });
  });

  it("keeps the real links as typed, trimmed", () => {
    const parsed = UpdateShopInfoSchema.parse({ ...valid, facebookUrl: `  ${SHOP_LINKS.facebookUrl} ` });
    expect(parsed).toMatchObject(SHOP_LINKS);
  });

  it.each([
    ["an empty name", { name: "  " }],
    ["a phone with letters", { phone: "06-ABC-0108" }],
    ["an invalid email", { email: "rosinelda@" }],
    ["Facebook on another host", { facebookUrl: "https://example.com/rosineldaec" }],
    ["Instagram over http", { instagramUrl: "http://instagram.com/x" }],
    ["Facebook on fb.com (only facebook.com, D-037)", { facebookUrl: "https://fb.com/rosineldaec" }],
    ["Instagram on Facebook's host", { instagramUrl: "https://www.facebook.com/rosinelda_ec" }],
    ["WhatsApp on api.whatsapp.com (only wa.me)", { whatsappUrl: "https://api.whatsapp.com/send?phone=593992579079" }],
    ["WhatsApp over http", { whatsappUrl: "http://wa.me/593992579079" }],
    ["WhatsApp as a bare number (the column before 0006)", { whatsappUrl: "0992579079" }],
    ["the old whatsapp field", { whatsappUrl: undefined, whatsapp: "0992579079" }],
    ["an unknown field", { website: "https://x.test" }],
    ["a missing field", { tagline: undefined }],
    ["a featured product id that is not a positive integer", { featuredProductId: 1.5 }],
    ["a featured product id of zero", { featuredProductId: 0 }],
    ["a missing featured product", { featuredProductId: undefined }],
  ])("rejects %s", (_label, patch) => {
    expect(UpdateShopInfoSchema.safeParse({ ...valid, ...patch }).success).toBe(false);
  });
});

describe("featured product and highlights of the home page (D-035)", () => {
  const product = (id: number, categoryId: number, categoryName: string, imageUrl: string | null = `/p/${id}.webp`) => ({
    id,
    name: `P${id}`,
    description: null,
    priceCents: 100 * id,
    imageUrl,
    categoryId,
    categoryName,
  });
  const sellable = [product(1, 10, "Copas"), product(2, 10, "Copas"), product(3, 10, "Copas", null), product(4, 20, "Bebidas"), product(5, 30, "Café")];

  it("names the featured product only while it is on sale", () => {
    expect(pickFeatured(sellable, 2)).toEqual({ id: 2, name: "P2", description: null, priceCents: 200, imageUrl: "/p/2.webp", categoryName: "Copas" });
    expect(pickFeatured(sellable, 99)).toBeNull(); // deactivated or in an inactive category
    expect(pickFeatured(sellable, null)).toBeNull();
  });

  it("takes products with a photo one category at a time, skipping the hero's", () => {
    const menu = groupMenu(sellable);
    expect(pickHighlights(menu, 3, 1).map((p) => p.id)).toEqual([2, 4, 5]);
    expect(pickHighlights(menu, 10, null).map((p) => p.id)).toEqual([1, 4, 5, 2]); // never one without a photo
    expect(pickHighlights(menu, 2, null).map((p) => p.categoryName)).toEqual(["Copas", "Bebidas"]);
    expect(pickHighlights([], 4, null)).toEqual([]);
  });

  it("never picks an illustration (D-038): the full-bleed tiles are the client's photos", () => {
    const withIllustrations = [
      product(6, 5, "Sabores", "/uploads/catalog/seed/illustrations/sabores/mora.webp"),
      product(7, 5, "Sabores", "https://x.public.blob.vercel-storage.com/catalog/seed/illustrations/sabores/coco.webp"),
      ...sellable,
    ];
    expect(pickHighlights(groupMenu(withIllustrations), 10, null).map((p) => p.id)).toEqual([1, 4, 5, 2]);
  });
});

describe("pictures of the promotion cards (D-039)", () => {
  const p = (id: number, name: string, categoryId: number, imageUrl: string | null = `/p/${id}.webp`) => ({ id, name, description: null, priceCents: 100, imageUrl, categoryId, categoryName: `C${categoryId}` });
  const menu = groupMenu([
    p(1, "Copa Rosinelda", 10),
    p(2, "Copa Frisky", 10),
    p(3, "Waffle", 20),
    p(4, "Café", 30),
    p(5, "Mora", 40, "https://x.public.blob.vercel-storage.com/catalog/seed/illustrations/sabores/mora.webp"),
    p(6, "Copa", 10, null),
  ]);
  const promo = (title: string, description: string | null = null, imageUrl: string | null = null) => ({ title, description, imageUrl });

  it("keeps the promotion's own image", () => {
    expect(promotionPictures([promo("Martes de copas", null, "/promo.webp")], menu, null)).toEqual(["/promo.webp"]);
  });

  it("takes the photo of the product the promotion names, accents and case aside; the longest name wins", () => {
    expect(promotionPictures([promo("Martes de copas 2 × 1", "La segunda COPA ROSINELDA va por cuenta de la casa.")], menu, null)).toEqual(["/p/1.webp"]);
    expect(promotionPictures([promo("Cafe y waffle de la tarde")], menu, null)).toEqual(["/p/3.webp"]);
  });

  it("falls back to the next highlight photo, never an illustration, never the featured product's, and does not repeat one", () => {
    const pics = promotionPictures([promo("Copa Rosinelda"), promo("Copa Rosinelda otra vez"), promo("Algo sin nombre"), promo("Mora del día")], menu, 2);
    expect(pics[0]).toBe("/p/1.webp");
    expect(new Set(pics.filter(Boolean)).size).toBe(pics.filter(Boolean).length);
    expect(pics).not.toContain("/p/2.webp");
    expect(pics.some((u) => u?.includes("illustrations"))).toBe(false);
    expect(pics.at(-1)).toBeNull(); // only three photos besides the featured one
  });
});
