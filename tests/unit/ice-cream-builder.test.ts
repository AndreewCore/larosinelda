import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { seedSiteReport } from "../../scripts/lib/run-seed";
import { GLASS_FRONT_OPACITY, layoutIceCream, PIECE_SIZES } from "@/components/site/builder/builder-layout";
import type { SeedResult } from "@/db/seed";
import { CATALOG_SEED } from "@/db/seed-catalog";
import {
  BUILDER_BASES,
  BUILDER_CHERRY,
  BUILDER_CROWNS,
  BUILDER_PIECES,
  BUILDER_SAUCES,
  BUILDER_TOPPINGS,
  buildIceCream,
  builderTotalCents,
  describeIceCream,
  FLAVOUR_CATEGORY,
  initialSelection,
  normalizeSelection,
  resolveBuilderMenu,
  tillLines,
  withBase,
  type BuilderCatalogRow,
  type BuilderMenu,
} from "@/modules/site/domain/ice-cream-builder";
import { quoteOrder } from "@/modules/sales/domain/pricing";
import { ILLUSTRATION_PREFIX, isIllustrationUrl } from "@/modules/catalog/domain/product-image";

// D-038: the builder's composition lives in code, its products and prices in
// the catalogue. These tests run it over the seeded catalogue.

/** The seeded catalogue as the database returns it: ids in order, prices from the seed. */
const SEEDED: BuilderCatalogRow[] = CATALOG_SEED.flatMap((c) => c.products.map((p) => ({ name: p.name, priceCents: p.priceCents, categorySlug: c.slug }))).map((p, i) => ({
  ...p,
  id: i + 1,
}));
const seededPrice = (name: string) => SEEDED.find((p) => p.name === name)!.priceCents;
const menu = resolveBuilderMenu(SEEDED)!;
const id = (list: { productId: number; name: string }[], name: string) => list.find((o) => o.name === name)!.productId;

describe("builder menu from the catalogue", () => {
  it("every product the builder names is created by the seed, so production gets it from pnpm seed:prod", () => {
    const keys = new Set(SEEDED.map((p) => `${p.categorySlug}/${p.name}`));
    for (const { ref } of [...BUILDER_BASES, ...BUILDER_SAUCES, ...BUILDER_TOPPINGS, ...BUILDER_CROWNS, BUILDER_CHERRY]) {
      expect(keys.has(`${ref.categorySlug}/${ref.name}`), `${ref.categorySlug}/${ref.name}`).toBe(true);
    }
  });

  it("offers six bases with their scoops, the eight flavours and every extra, each with its catalogue price", () => {
    expect(menu.bases.map((b) => [b.name, b.kind, b.scoops])).toEqual([
      ["Cono simple", "cone", 1],
      ["Cono doble", "cone", 2],
      ["Cono triple", "cone", 3],
      ["Canasta de waffle", "basket", 2],
      ["Vaso de helado", "cup", 2],
      ["Copa de cristal", "glass", 3],
    ]);
    expect(menu.flavours.map((f) => f.piece).sort()).toEqual(BUILDER_PIECES.filter((p) => p.startsWith("bola-")).sort());
    expect(menu.sauces).toHaveLength(2);
    expect(menu.toppings).toHaveLength(6);
    expect(menu.crowns).toHaveLength(2);
    expect(menu.cherry?.name).toBe("Cereza");
    for (const o of [...menu.bases, ...menu.flavours, ...menu.sauces, ...menu.toppings, ...menu.crowns, menu.cherry!]) {
      expect(o.priceCents, o.name).toBe(seededPrice(o.name));
    }
  });

  it("the prices are whatever the database says: a changed price is the option's price", () => {
    const changed = resolveBuilderMenu(SEEDED.map((p) => (p.name === "Cono doble" ? { ...p, priceCents: 999 } : p)))!;
    expect(changed.bases.find((b) => b.name === "Cono doble")!.priceCents).toBe(999);
  });

  it("drops an option whose product is not on sale, was renamed or moved to another category", () => {
    const rows = SEEDED.filter((p) => p.name !== "Frambuesa")
      .map((p) => (p.name === "Barquillo" ? { ...p, name: "Barquillo crocante" } : p))
      .map((p) => (p.name === "Cono triple" ? { ...p, categorySlug: "copas" } : p));
    const m = resolveBuilderMenu(rows)!;
    expect(m.toppings.map((t) => t.name)).toEqual(["Chispas de colores", "Galleta", "Fresa picada", "Kiwi picado"]);
    expect(m.bases.map((b) => b.name)).not.toContain("Cono triple");
  });

  it("a flavour with no illustration is left out; with no base or no flavour there is nothing to build", () => {
    const withNew = resolveBuilderMenu([...SEEDED, { id: 999, name: "Pistacho", priceCents: 100, categorySlug: FLAVOUR_CATEGORY }])!;
    expect(withNew.flavours.map((f) => f.name)).not.toContain("Pistacho");
    expect(resolveBuilderMenu(SEEDED.filter((p) => p.categorySlug !== FLAVOUR_CATEGORY))).toBeNull();
    expect(resolveBuilderMenu(SEEDED.filter((p) => !BUILDER_BASES.some((b) => b.ref.name === p.name)))).toBeNull();
    expect(resolveBuilderMenu([])).toBeNull();
  });

  it("steps without options are empty lists, not errors", () => {
    const m = resolveBuilderMenu(SEEDED.filter((p) => p.categorySlug !== "toppings"))!;
    expect([m.sauces, m.toppings, m.crowns, m.cherry]).toEqual([[], [], [], null]);
  });
});

describe("selection", () => {
  it("starts on the first base with different flavours and nothing on top", () => {
    const s = initialSelection(menu);
    expect(s.baseId).toBe(menu.bases[0].productId);
    expect(s.flavourIds).toHaveLength(1);
    expect([s.sauceId, s.toppingIds, s.crownId, s.cherry]).toEqual([null, [], null, false]);
  });

  it("changing the base keeps the chosen flavours up to its scoops and fills new scoops with unused ones", () => {
    const mora = id(menu.flavours, "Mora");
    const triple = withBase(menu, { ...initialSelection(menu), flavourIds: [mora] }, id(menu.bases, "Cono triple"));
    expect(triple.flavourIds).toHaveLength(3);
    expect(triple.flavourIds[0]).toBe(mora);
    expect(new Set(triple.flavourIds).size).toBe(3);
    expect(withBase(menu, triple, id(menu.bases, "Cono simple")).flavourIds).toEqual([mora]);
  });

  it("normalising drops ids the menu does not have and keeps toppings once, in the menu's order", () => {
    const s = normalizeSelection(menu, {
      baseId: 12345,
      flavourIds: [777],
      sauceId: 888,
      toppingIds: [id(menu.toppings, "Frambuesa"), 999, id(menu.toppings, "Galleta"), id(menu.toppings, "Galleta")],
      crownId: id(menu.flavours, "Mora"), // not a crown
      cherry: true,
    });
    expect(s.baseId).toBe(menu.bases[0].productId);
    expect(s.flavourIds).toHaveLength(1);
    expect(menu.flavours.some((f) => f.productId === s.flavourIds[0])).toBe(true);
    expect(s.sauceId).toBeNull();
    expect(s.toppingIds).toEqual([id(menu.toppings, "Galleta"), id(menu.toppings, "Frambuesa")]);
    expect(s.crownId).toBeNull();
    expect(s.cherry).toBe(true);
    const noCherry: BuilderMenu = { ...menu, cherry: null };
    expect(normalizeSelection(noCherry, s).cherry).toBe(false);
  });
});

describe("price and summary", () => {
  const full = buildIceCream(menu, {
    baseId: id(menu.bases, "Copa de cristal"),
    flavourIds: [id(menu.flavours, "Mora"), id(menu.flavours, "Mora"), id(menu.flavours, "Coco")],
    sauceId: id(menu.sauces, "Salsa de chocolate"),
    toppingIds: [id(menu.toppings, "Kiwi picado"), id(menu.toppings, "Chispas de colores")],
    crownId: id(menu.crowns, "Crema chantilly"),
    cherry: true,
  });

  it("the till lines are the base and each extra; the scoops are not charged again", () => {
    expect(tillLines(full).map((l) => l.name)).toEqual(["Copa de cristal", "Salsa de chocolate", "Chispas de colores", "Kiwi picado", "Crema chantilly", "Cereza"]);
    const expected = ["Copa de cristal", "Salsa de chocolate", "Chispas de colores", "Kiwi picado", "Crema chantilly", "Cereza"].reduce((n, name) => n + seededPrice(name), 0);
    expect(builderTotalCents(full)).toBe(expected);
    expect(builderTotalCents(buildIceCream(menu, initialSelection(menu)))).toBe(seededPrice("Cono simple"));
  });

  it("the total is the subtotal the POS computes for the same lines (before IVA, D-028)", () => {
    const quote = quoteOrder(
      tillLines(full).map((l) => ({ productId: l.productId, unitPriceCents: l.priceCents, quantity: 1 })),
      { type: "NONE" },
      1500,
    );
    expect(quote.subtotalCents).toBe(builderTotalCents(full));
  });

  it("names the ice cream in one sentence, each flavour once", () => {
    expect(describeIceCream(full)).toBe("Copa de cristal de Mora y Coco con salsa de chocolate, chispas de colores, kiwi picado, crema chantilly y cereza");
    expect(describeIceCream(buildIceCream(menu, initialSelection(menu)))).toMatch(/^Cono simple de \p{L}+$/u);
  });
});

describe("picture layout", () => {
  const files = readdirSync(fileURLToPath(new URL("../../public/brand/builder", import.meta.url)));

  it("the 26 illustrations are the pieces the builder knows, with their real sizes", async () => {
    expect(files.sort()).toEqual(BUILDER_PIECES.map((p) => `${p}.webp`).sort());
    expect(files).toHaveLength(26);
    for (const piece of BUILDER_PIECES) {
      const meta = await sharp(fileURLToPath(new URL(`../../public/brand/builder/${piece}.webp`, import.meta.url))).metadata();
      expect([meta.format, meta.width, meta.height, meta.hasAlpha], piece).toEqual(["webp", ...PIECE_SIZES[piece], true]);
    }
  });

  const everyBase = menu.bases.map((b) => [b.name, b.productId] as const);

  it.each(everyBase)("%s with everything on top stays inside the stage", (_name, baseId) => {
    const built = buildIceCream(menu, {
      ...withBase(menu, initialSelection(menu), baseId),
      sauceId: menu.sauces[0].productId,
      toppingIds: menu.toppings.map((t) => t.productId),
      crownId: menu.crowns[0].productId,
      cherry: true,
    });
    const pieces = layoutIceCream(built);
    for (const p of pieces) {
      const heightPct = (p.width * (PIECE_SIZES[p.piece][1] / PIECE_SIZES[p.piece][0]) * 400) / 500;
      expect(p.left, p.key).toBeGreaterThanOrEqual(0);
      expect(p.left + p.width, p.key).toBeLessThanOrEqual(100.01);
      expect(p.bottom, p.key).toBeGreaterThanOrEqual(0);
      expect(p.bottom + heightPct, p.key).toBeLessThanOrEqual(100.01);
    }
    expect(pieces.filter((p) => p.key.startsWith("scoop-"))).toHaveLength(built.base.scoops);
    expect(pieces.at(-1)!.key).toBe("cherry");
  });

  it("scoops sit on a cone, behind a waffle basket's wall and behind a faint copy of a glass", () => {
    const layout = (name: string) => layoutIceCream(buildIceCream(menu, withBase(menu, initialSelection(menu), id(menu.bases, name))));
    const z = (pieces: ReturnType<typeof layoutIceCream>, key: string) => pieces.find((p) => p.key === key)!.z;

    const cone = layout("Cono doble");
    expect(z(cone, "scoop-0")).toBeGreaterThan(z(cone, "base"));
    expect(cone.some((p) => p.opacity !== undefined)).toBe(false);

    const basket = layout("Canasta de waffle");
    expect(z(basket, "scoop-0")).toBeLessThan(z(basket, "base"));
    expect(z(basket, "scoop-1")).toBeGreaterThan(z(basket, "base"));

    for (const name of ["Vaso de helado", "Copa de cristal"]) {
      const glass = layout(name);
      const front = glass.find((p) => p.key === "base-front")!;
      expect(front.opacity).toBe(GLASS_FRONT_OPACITY);
      for (const p of glass.filter((q) => q.key.startsWith("scoop-"))) {
        expect(p.z).toBeGreaterThan(z(glass, "base"));
        expect(p.z).toBeLessThan(front.z);
      }
    }
  });

  it("the builder's code holds no price: amounts come only from the menu", () => {
    for (const file of ["src/components/site/builder/ice-cream-builder.tsx", "src/components/site/builder/builder-layout.ts", "src/modules/site/domain/ice-cream-builder.ts", "src/app/arma-tu-helado/page.tsx"]) {
      const source = readFileSync(fileURLToPath(new URL(`../../${file}`, import.meta.url)), "utf8");
      expect(source, file).not.toMatch(/priceCents\s*:\s*\d/);
      expect(source, file).not.toMatch(/\$\s?\d/);
    }
  });
});

describe("illustrations as product pictures (D-038)", () => {
  const files = new Set(readdirSync(fileURLToPath(new URL("../../public/brand/builder", import.meta.url))));
  const seeded = CATALOG_SEED.flatMap((c) => c.products.map((p) => ({ ...p, key: `${c.slug}/${p.name}` })));

  it("every illustration given to a product is a piece of public/brand/builder/, and no product has a photo and an illustration", () => {
    const illustrated = seeded.filter((p) => p.illustration);
    expect(illustrated).toHaveLength(25);
    for (const p of illustrated) {
      expect(files.has(`${p.illustration}.webp`), p.key).toBe(true);
      expect(p.image, p.key).toBeUndefined();
    }
  });

  it("flavours, bases and toppings take the builder's own piece; only «Fruta picada» keeps the placeholder", () => {
    const byKey = new Map(seeded.map((p) => [p.key, p.illustration]));
    for (const f of menu.flavours) expect(byKey.get(`sabores/${f.name}`), f.name).toBe(f.piece);
    for (const b of BUILDER_BASES) {
      expect(byKey.get(`${b.ref.categorySlug}/${b.ref.name}`), b.ref.name).toBe(b.thumb);
    }
    for (const e of [...BUILDER_SAUCES, ...BUILDER_TOPPINGS, ...BUILDER_CROWNS, BUILDER_CHERRY]) {
      expect(byKey.get(`${e.ref.categorySlug}/${e.ref.name}`), e.ref.name).toBe(e.piece);
    }
    expect(seeded.filter((p) => !p.image && !p.illustration).map((p) => p.key)).toEqual(["toppings/Fruta picada"]);
  });

  it("recognises a seeded illustration's URL on Blob and on the local fallback, and nothing else", () => {
    expect(isIllustrationUrl(`https://x.public.blob.vercel-storage.com/${ILLUSTRATION_PREFIX}sabores/mora.webp`)).toBe(true);
    expect(isIllustrationUrl(`/uploads/${ILLUSTRATION_PREFIX}toppings/cereza.webp`)).toBe(true);
    expect(isIllustrationUrl("https://x.public.blob.vercel-storage.com/catalog/seed/copas/copa-frisky.webp")).toBe(false);
    expect(isIllustrationUrl("/uploads/catalog/uploads/abc.webp")).toBe(false);
    expect(isIllustrationUrl(null)).toBe(false);
  });
});

describe("seed report (pnpm seed and seed:prod)", () => {
  const result = (over: Partial<SeedResult>): SeedResult => ({
    usersCreated: [],
    settingsCreated: false,
    invoiceSequenceCreated: false,
    categoriesCreated: 0,
    productsCreated: 0,
    imagesUploaded: 0,
    suppliesCreated: 0,
    initialMovements: 0,
    recipesCreated: 0,
    shopInfoCreated: false,
    heroImageReplaced: false,
    shopInfoFilled: false,
    descriptionsFilled: 0,
    promotionsCreated: 0,
    imagesFilled: 0,
    ...over,
  });

  it("prints shopInfoFilled, heroImageReplaced, descriptionsFilled and promotionsCreated, also when nothing changed", () => {
    expect(seedSiteReport(result({}))).toEqual([
      "shop info: already present",
      "shopInfoFilled: no",
      "heroImageReplaced: no",
      "descriptionsFilled: 0",
      "promotionsCreated: 0",
      "imagesFilled: 0",
    ]);
    expect(seedSiteReport(result({ shopInfoFilled: true, heroImageReplaced: true, descriptionsFilled: 12, promotionsCreated: 2, imagesFilled: 25 }))).toEqual([
      "shop info: already present",
      "shopInfoFilled: yes (empty public fields or the video filled)",
      "heroImageReplaced: yes (pre-redesign hero swapped)",
      "descriptionsFilled: 12",
      "promotionsCreated: 2",
      "imagesFilled: 25",
    ]);
  });
});
