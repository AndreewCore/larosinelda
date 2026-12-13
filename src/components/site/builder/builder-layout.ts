import type { BuiltIceCream, PieceId } from "@/modules/site/domain/ice-cream-builder";

/*
 * Where each illustration of «Arma tu helado» goes (D-038). Pure: the
 * picture is laid out in abstract units from the floor up, then scaled to fit
 * a 4:5 stage and returned as percentages, so it needs no JavaScript to
 * resize and CSS can animate between two layouts.
 */

/** Natural size of every piece in public/brand/builder/ (checked against the files by tests/unit/ice-cream-builder.test.ts). */
export const PIECE_SIZES: Record<PieceId, readonly [number, number]> = {
  "bola-chocolate": [309, 276],
  "bola-coco": [315, 277],
  "bola-frutilla": [308, 278],
  "bola-guanabana": [308, 275],
  "bola-mora": [308, 279],
  "bola-naranjilla": [308, 279],
  "bola-taxo": [309, 280],
  "bola-vainilla": [310, 279],
  canasta: [233, 164],
  cereza: [129, 209],
  "cono-0": [284, 587],
  "cono-1": [311, 712],
  "cono-2": [305, 838],
  "cono-3": [292, 960],
  copa: [214, 250],
  "crema-chocolate": [413, 344],
  crema: [413, 343],
  "salsa-chocolate": [430, 288],
  "salsa-frutilla": [427, 294],
  "top-barquillo": [342, 234],
  "top-chispas": [339, 235],
  "top-frambuesa": [342, 204],
  "top-fresa": [341, 208],
  "top-galleta": [351, 245],
  "top-kiwi": [342, 197],
  vaso: [204, 216],
};

export const pieceSrc = (piece: PieceId) => `/brand/builder/${piece}.webp`;

/**
 * A piece on the stage: its box as percentages of the stage (left and bottom
 * edges, width), its stacking order and, for the glass's front wall, its opacity.
 */
export type PlacedPiece = { key: string; piece: PieceId; left: number; bottom: number; width: number; z: number; opacity?: number };

/** Stage proportions (4:5) and the empty margin kept around the picture, in the same units. */
const STAGE_W = 400;
const STAGE_H = 500;
const MARGIN = 24;
/** A small picture (one scoop) is enlarged at most this much, so it does not look blown up. */
const MAX_SCALE = 1.35;
/** Opacity of the copy of a glass drawn over its scoops, so they look inside it. */
export const GLASS_FRONT_OPACITY = 0.4;

type Box = { key: string; piece: PieceId; x: number; y: number; w: number; z: number; opacity?: number };

const heightOf = (piece: PieceId, w: number) => (w * PIECE_SIZES[piece][1]) / PIECE_SIZES[piece][0];

/**
 * How each kind of base holds its scoops, in units: the vessel's width, how
 * high the first scoop sits (fraction of the vessel's height), how much of
 * it sinks below that line, and how far each next one rises (fraction of a
 * scoop's width). `wall` says what hides the scoops inside: a waffle basket
 * is opaque, so the first `inside` scoops go behind it; a cup or a glass is
 * drawn behind every scoop and again in front, faint, as its glass wall (the
 * illustrations are not see-through themselves).
 */
const VESSELS = {
  cone: { piece: "cono-0", w: 130, scoopW: 150, firstAt: 1, sink: 0.33, rise: 0.6, wall: "none", inside: 0 },
  basket: { piece: "canasta", w: 210, scoopW: 150, firstAt: 0.6, sink: 0, rise: 0.5, wall: "opaque", inside: 1 },
  cup: { piece: "vaso", w: 170, scoopW: 146, firstAt: 0.1, sink: 0, rise: 0.6, wall: "glass", inside: 0 },
  glass: { piece: "copa", w: 210, scoopW: 132, firstAt: 0.48, sink: 0, rise: 0.55, wall: "glass", inside: 0 },
} as const;

/** Every piece of `built`, bottom-up, in percentages of the 4:5 stage. */
export function layoutIceCream(built: BuiltIceCream): PlacedPiece[] {
  const v = VESSELS[built.base.kind];
  const boxes: Box[] = [];
  const vesselH = heightOf(v.piece, v.w);
  boxes.push({ key: "base", piece: v.piece, x: 0, y: 0, w: v.w, z: v.wall === "glass" ? 10 : 30 });
  if (v.wall === "glass") boxes.push({ key: "base-front", piece: v.piece, x: 0, y: 0, w: v.w, z: 50, opacity: GLASS_FRONT_OPACITY });

  // Scoops: the first one rests on (or in) the vessel; each next one sits on the one below, covering its seam.
  let y = vesselH * v.firstAt - heightOf(built.flavours[0]?.piece ?? "bola-vainilla", v.scoopW) * v.sink;
  let top = { y: 0, w: v.scoopW, z: 0 };
  built.flavours.forEach((flavour, i) => {
    const z = i < v.inside ? 20 + i : 40 + i;
    boxes.push({ key: `scoop-${i}`, piece: flavour.piece, x: 0, y, w: v.scoopW, z });
    top = { y: y + heightOf(flavour.piece, v.scoopW), w: v.scoopW, z };
    y += v.scoopW * v.rise;
  });

  // Sauce and chopped toppings are caps shaped like a scoop's dome: their top meets the top scoop's top.
  if (built.sauce) {
    const w = top.w * 1.12;
    boxes.push({ key: "sauce", piece: built.sauce.piece, x: 0, y: top.y - heightOf(built.sauce.piece, w) + 4, w, z: 60 });
  }
  built.toppings.forEach((t, j) => {
    const w = top.w * (1.04 + j * 0.03);
    boxes.push({ key: `topping-${t.productId}`, piece: t.piece, x: 0, y: top.y - heightOf(t.piece, w) + 6 + j * 4, w, z: 61 + j });
  });

  let peak = top.y;
  if (built.crown) {
    const w = top.w * 0.95;
    const h = heightOf(built.crown.piece, w);
    boxes.push({ key: "crown", piece: built.crown.piece, x: 0, y: top.y - h * 0.35, w, z: 80 });
    peak = top.y + h * 0.65;
  }
  if (built.cherry) {
    const w = 40;
    boxes.push({ key: "cherry", piece: built.cherry.piece, x: w * 0.08, y: peak - heightOf(built.cherry.piece, w) * 0.3, w, z: 90 });
  }
  return fitToStage(boxes);
}

/** Scales the picture to fill the stage (up to MAX_SCALE), centred and standing on the bottom margin. */
function fitToStage(boxes: readonly Box[]): PlacedPiece[] {
  const left = Math.min(...boxes.map((b) => b.x - b.w / 2));
  const right = Math.max(...boxes.map((b) => b.x + b.w / 2));
  const bottom = Math.min(...boxes.map((b) => b.y));
  const topEdge = Math.max(...boxes.map((b) => b.y + heightOf(b.piece, b.w)));
  const scale = Math.min((STAGE_W - 2 * MARGIN) / (right - left), (STAGE_H - 2 * MARGIN) / (topEdge - bottom), MAX_SCALE);
  const centre = (left + right) / 2;
  const pct = (n: number, of: number) => Math.round((n / of) * 100_000) / 1000;
  return boxes.map((b) => ({
    key: b.key,
    piece: b.piece,
    left: pct(STAGE_W / 2 + (b.x - b.w / 2 - centre) * scale, STAGE_W),
    bottom: pct(MARGIN + (b.y - bottom) * scale, STAGE_H),
    width: pct(b.w * scale, STAGE_W),
    z: b.z,
    ...(b.opacity === undefined ? {} : { opacity: b.opacity }),
  }));
}
