import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { seedSiteReport } from "../../scripts/lib/run-seed";
import { heightOf, layoutIceCream, PIECE_SIZES, RIM, rimClipMask, scoopPosition, SHEEN_OPACITY, sheenMask, type Vessel } from "@/components/site/builder/builder-layout";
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
      ["Canasta de waffle", "basket", 3],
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
    const { pieces, shadow } = layoutIceCream(built);
    expect(shadow.left).toBeGreaterThanOrEqual(0);
    expect(shadow.left + shadow.width).toBeLessThanOrEqual(100.01);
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

  it("follows the prototype: cone stack, two scoops side by side in a basket or glass with one on top, two in a cup", () => {
    const layout = (name: string) => layoutIceCream(buildIceCream(menu, withBase(menu, initialSelection(menu), id(menu.bases, name)))).pieces;
    const get = (pieces: ReturnType<typeof layout>, key: string) => pieces.find((p) => p.key === key)!;

    const cone = layout("Cono triple");
    expect(get(cone, "scoop-0").z).toBeGreaterThan(get(cone, "base").z);
    expect(cone.some((p) => p.opacity !== undefined || p.mask)).toBe(false);
    // Each scoop is 1.1× the cone's width and rises 0.6 scoop-widths (Helados.png), all centred.
    expect(get(cone, "scoop-0").width / get(cone, "base").width).toBeCloseTo(1.1, 2);
    const rise = (get(cone, "scoop-1").bottom - get(cone, "scoop-0").bottom) * 500;
    expect(rise / (get(cone, "scoop-0").width * 400)).toBeCloseTo(0.6, 2);

    for (const name of ["Canasta de waffle", "Copa de cristal"]) {
      const pieces = layout(name);
      const [left, right, upper] = [0, 1, 2].map((i) => get(pieces, `scoop-${i}`));
      expect(left.bottom, name).toBeCloseTo(right.bottom, 3);
      expect(left.left, name).toBeLessThan(right.left);
      expect(upper.left, name).toBeGreaterThan(left.left);
      expect(upper.left, name).toBeLessThan(right.left);
      expect(upper.bottom, name).toBeGreaterThan(left.bottom);
      // The lower two are clipped at the rim; the one on top is whole and above the glass's front wall.
      expect(left.mask?.layers, name).toContain("radial-gradient");
      expect(right.mask?.layers, name).toContain("radial-gradient");
      expect(upper.mask, name).toBeUndefined();
      expect(left.z).toBeGreaterThan(get(pieces, "base").z);
    }
    // Only the glass is see-through: its silhouette is a mask layer, and it has a front wall with the rim cut out.
    expect(get(layout("Canasta de waffle"), "scoop-0").mask!.layers).not.toContain("url(");
    expect(layout("Canasta de waffle").some((p) => p.key === "base-front")).toBe(false);
    const glass = layout("Copa de cristal");
    expect(get(glass, "scoop-0").mask!.layers).toContain("url(/brand/builder/copa.webp)");
    const front = get(glass, "base-front");
    expect(front).toMatchObject({ opacity: SHEEN_OPACITY, mask: { composite: "subtract" } });
    expect(get(glass, "scoop-1").z).toBeLessThan(front.z);
    expect(get(glass, "scoop-2").z).toBeGreaterThan(front.z);

    const cup = layout("Vaso de helado");
    const [bottom, peek] = [get(cup, "scoop-0"), get(cup, "scoop-1")];
    expect(bottom.left).toBeCloseTo(peek.left, 3);
    // The second scoop rises 0.55 scoop-widths and peeks over the rim; both are seen through the glass.
    expect(((peek.bottom - bottom.bottom) * 500) / (bottom.width * 400)).toBeCloseTo(0.55, 2);
    for (const p of [bottom, peek]) expect(p.mask!.layers).toContain("url(/brand/builder/vaso.webp)");
    expect(get(cup, "base-front")).toMatchObject({ opacity: SHEEN_OPACITY, mask: { composite: "subtract" } });
  });

  it("rim and sheen masks: the prototype's layers, in the coordinates of the masked piece", () => {
    const len = (u: number) => `${u}u`;
    const copa: Vessel = { piece: "copa", x: 100, y: 26, w: 200, h: heightOf("copa", 200), seeThrough: true };
    const scoop = { piece: "bola-mora" as const, x: 110, y: 200, w: 100 };
    const top = scoop.y + heightOf("bola-mora", 100);
    const dy = top - (copa.y + copa.h);
    const line = dy + copa.h * RIM.copa.cy;
    const [above, rim, through] = rimClipMask(scoop, copa, len).layers.split(/,\s(?=linear|radial|url)/);
    expect(above).toBe(`linear-gradient(black calc(100% - 6u), transparent) 0 0 / 100u ${line}u no-repeat`);
    expect(rim).toBe(
      `radial-gradient(closest-side, black 97%, transparent 100%) ${-10 + 200 * (0.5 - RIM.copa.rx)}u ${dy + copa.h * (RIM.copa.cy - RIM.copa.ry)}u / ${200 * RIM.copa.rx * 2}u ${copa.h * RIM.copa.ry * 2}u no-repeat`,
    );
    expect(through).toBe(`url(/brand/builder/copa.webp) -10u ${dy}u / 200u ${copa.h}u no-repeat`);
    // An opaque basket hides what is below the rim except its opening; a scoop wholly below the line keeps only the opening.
    const basket: Vessel = { ...copa, piece: "canasta", h: heightOf("canasta", 200), seeThrough: false };
    expect(rimClipMask({ ...scoop, y: -500 }, basket, len).layers).toMatch(/^linear-gradient\(black calc\(100% - 6u\), transparent\) 0 0 \/ 100u 0u no-repeat, radial-gradient/);
    expect(rimClipMask(scoop, basket, len).layers).not.toContain("url(");

    const sheen = sheenMask(copa, len);
    expect(sheen.composite).toBe("subtract");
    expect(sheen.layers.startsWith(`linear-gradient(transparent ${copa.h * RIM.copa.cy}u, black ${copa.h * RIM.copa.cy}u), radial-gradient`)).toBe(true);
  });

  it("names each scoop by where it sits, as the prototype's where()", () => {
    expect([0, 1, 2].map((i) => scoopPosition("basket", i, 3))).toEqual(["izquierda", "derecha", "arriba, al centro"]);
    expect([0, 1, 2].map((i) => scoopPosition("glass", i, 3))).toEqual(["izquierda", "derecha", "arriba, al centro"]);
    expect([0, 1].map((i) => scoopPosition("cup", i, 2))).toEqual(["abajo", "arriba"]);
    expect([0, 1, 2].map((i) => scoopPosition("cone", i, 3))).toEqual(["abajo", "medio", "arriba"]);
    expect(scoopPosition("cone", 0, 1)).toBe("");
  });

  it("the builder's code holds no price: amounts come only from the menu", () => {
    for (const file of ["src/components/site/builder/ice-cream-builder.tsx", "src/components/site/builder/builder-layout.ts", "src/modules/site/domain/ice-cream-builder.ts", "src/components/site/builder/builder-section.tsx", "src/components/site/builder/builder-styles.ts"]) {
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

  it("flavours, bases and toppings take the builder's own piece; none is left on the placeholder («Fruta picada» was retired)", () => {
    const byKey = new Map(seeded.map((p) => [p.key, p.illustration]));
    for (const f of menu.flavours) expect(byKey.get(`sabores/${f.name}`), f.name).toBe(f.piece);
    for (const b of BUILDER_BASES) {
      expect(byKey.get(`${b.ref.categorySlug}/${b.ref.name}`), b.ref.name).toBe(b.thumb);
    }
    for (const e of [...BUILDER_SAUCES, ...BUILDER_TOPPINGS, ...BUILDER_CROWNS, BUILDER_CHERRY]) {
      expect(byKey.get(`${e.ref.categorySlug}/${e.ref.name}`), e.ref.name).toBe(e.piece);
    }
    expect(seeded.filter((p) => !p.image && !p.illustration).map((p) => p.key)).toEqual([]);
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
    photosSharpened: 0,
    basketUpgraded: false,
    productsRetired: 0,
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
      "photosSharpened: 0",
      "basketUpgraded: no",
    ]);
    expect(seedSiteReport(result({ shopInfoFilled: true, heroImageReplaced: true, descriptionsFilled: 12, promotionsCreated: 2, imagesFilled: 25, photosSharpened: 24, basketUpgraded: true }))).toEqual([
      "shop info: already present",
      "shopInfoFilled: yes (empty public fields or the video filled)",
      "heroImageReplaced: yes (pre-redesign hero swapped)",
      "descriptionsFilled: 12",
      "promotionsCreated: 2",
      "imagesFilled: 25",
      "photosSharpened: 24",
      "basketUpgraded: yes (three scoops, version bumped)",
    ]);
  });
});
