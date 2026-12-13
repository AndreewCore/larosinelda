/**
 * «Arma tu helado» (D-038): the step-by-step ice cream builder of the public
 * site. Pure. Every option is a sellable product of the catalogue, found by
 * its category slug and name (the seed's identity, as for recipes), and every
 * price is that product's price_cents read from the database: this file holds
 * the composition (which product goes in which step, how many scoops a base
 * takes, which illustration draws it), never an amount.
 */
import { Money } from "@/shared/money";
import { slugify } from "@/shared/text";

/** A catalogue product named by the seed's identity: category slug and product name. */
export type CatalogRef = { categorySlug: string; name: string };

/** How a base is drawn: a cone holds its scoops stacked on top, the others hold them inside. */
export type BaseKind = "cone" | "basket" | "cup" | "glass";

/** File names (without .webp) of the illustrations in public/brand/builder/. */
export const BUILDER_PIECES = [
  "cono-0",
  "cono-1",
  "cono-2",
  "cono-3",
  "canasta",
  "vaso",
  "copa",
  "bola-vainilla",
  "bola-chocolate",
  "bola-frutilla",
  "bola-mora",
  "bola-naranjilla",
  "bola-taxo",
  "bola-guanabana",
  "bola-coco",
  "salsa-chocolate",
  "salsa-frutilla",
  "top-chispas",
  "top-galleta",
  "top-barquillo",
  "top-fresa",
  "top-kiwi",
  "top-frambuesa",
  "crema",
  "crema-chocolate",
  "cereza",
] as const;
export type PieceId = (typeof BUILDER_PIECES)[number];

type BaseSpec = { ref: CatalogRef; kind: BaseKind; scoops: number; thumb: PieceId };
type ExtraSpec = { ref: CatalogRef; piece: PieceId };

const conos = (name: string): CatalogRef => ({ categorySlug: "conos", name });
const toppings = (name: string): CatalogRef => ({ categorySlug: "toppings", name });

/**
 * Bases in the order the builder offers them. The scoop count matches the
 * seeded description and recipe ("con tres bolas" for the basket since
 * D-039); the base's price includes its scoops,
 * as at the till, where a «Cono doble» is rung up alone.
 */
export const BUILDER_BASES: readonly BaseSpec[] = [
  { ref: conos("Cono simple"), kind: "cone", scoops: 1, thumb: "cono-1" },
  { ref: conos("Cono doble"), kind: "cone", scoops: 2, thumb: "cono-2" },
  { ref: conos("Cono triple"), kind: "cone", scoops: 3, thumb: "cono-3" },
  { ref: conos("Canasta de waffle"), kind: "basket", scoops: 3, thumb: "canasta" },
  { ref: { categorySlug: "vasos-y-copas", name: "Vaso de helado" }, kind: "cup", scoops: 2, thumb: "vaso" },
  { ref: { categorySlug: "vasos-y-copas", name: "Copa de cristal" }, kind: "glass", scoops: 3, thumb: "copa" },
];

/** Category whose active products are the flavours; each needs an illustration named `bola-<slug of its name>`. */
export const FLAVOUR_CATEGORY = "sabores";

export const BUILDER_SAUCES: readonly ExtraSpec[] = [
  { ref: toppings("Salsa de chocolate"), piece: "salsa-chocolate" },
  { ref: toppings("Salsa de frutilla"), piece: "salsa-frutilla" },
];

export const BUILDER_TOPPINGS: readonly ExtraSpec[] = [
  { ref: toppings("Chispas de colores"), piece: "top-chispas" },
  { ref: toppings("Galleta"), piece: "top-galleta" },
  { ref: toppings("Barquillo"), piece: "top-barquillo" },
  { ref: toppings("Fresa picada"), piece: "top-fresa" },
  { ref: toppings("Kiwi picado"), piece: "top-kiwi" },
  { ref: toppings("Frambuesa"), piece: "top-frambuesa" },
];

export const BUILDER_CROWNS: readonly ExtraSpec[] = [
  { ref: toppings("Crema chantilly"), piece: "crema" },
  { ref: toppings("Crema con chocolate"), piece: "crema-chocolate" },
];

export const BUILDER_CHERRY: ExtraSpec = { ref: toppings("Cereza"), piece: "cereza" };

/** A sellable product as the builder reads it from the database. */
export type BuilderCatalogRow = { id: number; name: string; priceCents: number; categorySlug: string };

export type BuilderOption = { productId: number; name: string; priceCents: number; piece: PieceId };
export type BuilderBase = BuilderOption & { kind: BaseKind; scoops: number };

/** What the builder offers today: only options whose product is on sale, with its current price. */
export type BuilderMenu = {
  bases: BuilderBase[];
  /** Scoop flavours; the base's price already includes its scoops. */
  flavours: BuilderOption[];
  sauces: BuilderOption[];
  toppings: BuilderOption[];
  crowns: BuilderOption[];
  cherry: BuilderOption | null;
};

const key = (ref: CatalogRef) => `${ref.categorySlug}/${ref.name}`;
const isPiece = (value: string): value is PieceId => (BUILDER_PIECES as readonly string[]).includes(value);

/**
 * The builder's menu from the sellable products (active, in an active
 * category). A product renamed, moved or deactivated in the panel drops its
 * option; null when no base or no flavour is left, since nothing can be built.
 */
export function resolveBuilderMenu(rows: readonly BuilderCatalogRow[]): BuilderMenu | null {
  const byKey = new Map(rows.map((r) => [key({ categorySlug: r.categorySlug, name: r.name }), r]));
  const option = ({ ref, piece }: ExtraSpec): BuilderOption | null => {
    const row = byKey.get(key(ref));
    return row ? { productId: row.id, name: row.name, priceCents: row.priceCents, piece } : null;
  };
  const options = (specs: readonly ExtraSpec[]) => specs.map(option).filter((o): o is BuilderOption => o !== null);

  const bases = BUILDER_BASES.flatMap(({ ref, kind, scoops, thumb }) => {
    const o = option({ ref, piece: thumb });
    return o ? [{ ...o, kind, scoops }] : [];
  });
  const flavours = rows.flatMap((r) => {
    const piece = `bola-${slugify(r.name)}`;
    return r.categorySlug === FLAVOUR_CATEGORY && isPiece(piece) ? [{ productId: r.id, name: r.name, priceCents: r.priceCents, piece }] : [];
  });
  if (bases.length === 0 || flavours.length === 0) return null;
  return {
    bases,
    flavours,
    sauces: options(BUILDER_SAUCES),
    toppings: options(BUILDER_TOPPINGS),
    crowns: options(BUILDER_CROWNS),
    cherry: option(BUILDER_CHERRY),
  };
}

/** The customer's choices, by product id. */
export type BuilderSelection = {
  baseId: number;
  /** One flavour per scoop of the base, bottom first. */
  flavourIds: number[];
  sauceId: number | null;
  toppingIds: number[];
  crownId: number | null;
  cherry: boolean;
};

/** The first base with the first flavours, one per scoop, and nothing on top. */
export function initialSelection(menu: BuilderMenu): BuilderSelection {
  const base = menu.bases[0];
  return { baseId: base.productId, flavourIds: fillFlavours(menu, [], base.scoops), sauceId: null, toppingIds: [], crownId: null, cherry: false };
}

/** `chosen` cut or extended to `scoops`, new scoops taking flavours not used yet when there are any. */
function fillFlavours(menu: BuilderMenu, chosen: readonly number[], scoops: number): number[] {
  const out = chosen.slice(0, scoops);
  for (let i = out.length; i < scoops; i++) {
    const unused = menu.flavours.find((f) => !out.includes(f.productId)) ?? menu.flavours[0];
    out.push(unused.productId);
  }
  return out;
}

/**
 * A selection the menu can serve: unknown ids dropped or replaced, one flavour
 * per scoop of the base, toppings once each in the menu's order.
 */
export function normalizeSelection(menu: BuilderMenu, selection: BuilderSelection): BuilderSelection {
  const base = menu.bases.find((b) => b.productId === selection.baseId) ?? menu.bases[0];
  const flavourIds = selection.flavourIds.filter((id) => menu.flavours.some((f) => f.productId === id));
  const has = (list: readonly BuilderOption[], id: number | null) => id !== null && list.some((o) => o.productId === id);
  return {
    baseId: base.productId,
    flavourIds: fillFlavours(menu, flavourIds, base.scoops),
    sauceId: has(menu.sauces, selection.sauceId) ? selection.sauceId : null,
    toppingIds: menu.toppings.filter((t) => selection.toppingIds.includes(t.productId)).map((t) => t.productId),
    crownId: has(menu.crowns, selection.crownId) ? selection.crownId : null,
    cherry: selection.cherry && menu.cherry !== null,
  };
}

/** The selection with another base: flavours kept up to its scoop count, new scoops filled. */
export function withBase(menu: BuilderMenu, selection: BuilderSelection, baseId: number): BuilderSelection {
  return normalizeSelection(menu, { ...selection, baseId });
}

/** The selected options, resolved against the menu, in the order they are drawn and listed. */
export type BuiltIceCream = {
  base: BuilderBase;
  flavours: BuilderOption[];
  sauce: BuilderOption | null;
  toppings: BuilderOption[];
  crown: BuilderOption | null;
  cherry: BuilderOption | null;
};

export function buildIceCream(menu: BuilderMenu, selection: BuilderSelection): BuiltIceCream {
  const s = normalizeSelection(menu, selection);
  const find = (list: readonly BuilderOption[], id: number | null) => list.find((o) => o.productId === id) ?? null;
  return {
    base: menu.bases.find((b) => b.productId === s.baseId)!,
    flavours: s.flavourIds.map((id) => find(menu.flavours, id)!),
    sauce: find(menu.sauces, s.sauceId),
    toppings: menu.toppings.filter((t) => s.toppingIds.includes(t.productId)),
    crown: find(menu.crowns, s.crownId),
    cherry: s.cherry ? menu.cherry : null,
  };
}

/**
 * Products the cashier rings up for this ice cream, one each: the base (its
 * scoops included) and every extra. The flavours are not lines: they are the
 * base's scoops, told to the cashier by name.
 */
export function tillLines(built: BuiltIceCream): BuilderOption[] {
  const extras = [built.sauce, ...built.toppings, built.crown, built.cherry].filter((o): o is BuilderOption => o !== null);
  return [built.base, ...extras];
}

/** Price before IVA, in cents: the sum of the till lines, exactly what the POS charges for them (D-028 adds IVA there). */
export function builderTotalCents(built: BuiltIceCream): number {
  return Money.sum(tillLines(built).map((l) => Money.fromCents(l.priceCents))).cents;
}

/** One sentence naming the ice cream, for the picture's accessible name and the summary. */
export function describeIceCream(built: BuiltIceCream): string {
  const list = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} y ${names.at(-1)}`);
  const flavours = [...new Set(built.flavours.map((f) => f.name))]; // «Cono doble de Mora», not «de Mora y Mora»
  const parts = [`${built.base.name} de ${list(flavours)}`];
  const extras = [built.sauce, ...built.toppings, built.crown, built.cherry].filter((o): o is BuilderOption => o !== null);
  if (extras.length) parts.push(`con ${list(extras.map((e) => e.name.toLowerCase()))}`);
  return parts.join(" ");
}
