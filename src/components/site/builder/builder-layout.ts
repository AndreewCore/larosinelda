import type { BaseKind, BuiltIceCream, PieceId } from "@/modules/site/domain/ice-cream-builder";

/*
 * Where each illustration of «Arma tu helado» goes (D-038, D-039). Pure: the
 * geometry of the participant's prototype (prototypes/constructor-helados,
 * layout(), rimClip() and sheenMask()) in abstract units from the floor up,
 * then scaled to fit a 4:5 stage and returned as percentages, so it needs no
 * JavaScript to resize and CSS can animate between two layouts. The masks
 * that sink scoops into a vessel are CSS mask layers in `cqw`, the width of
 * the stage (a size container), so they scale with it too.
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

/** A CSS mask: its layers and, for the glass's front wall, `subtract` (the rim opening is cut out of the wall). */
export type PieceMask = { layers: string; composite?: "subtract" };

/**
 * A piece on the stage: its box as percentages of the stage (left and bottom
 * edges, width), its stacking order and, for the glass's front wall, its
 * opacity; `mask` hides what a vessel's rim or wall would hide.
 */
export type PlacedPiece = { key: string; piece: PieceId; left: number; bottom: number; width: number; z: number; opacity?: number; mask?: PieceMask };

/** The soft shadow on the floor under the base, in percentages of the stage; `bottom` is the floor line (its centre). */
export type FloorShadow = { left: number; bottom: number; width: number };

export type StageLayout = { pieces: PlacedPiece[]; shadow: FloorShadow };

/** Stage proportions (4:5) and the empty margin kept around the picture, in the same units. */
const STAGE_W = 400;
const STAGE_H = 500;
const MARGIN = 24;
/** A small picture (one scoop) is enlarged at most this much, so it does not look blown up. */
const MAX_SCALE = 1.35;
/** Opacity of the glass's front wall (the prototype's sheen), drawn over the scoops inside it. */
export const SHEEN_OPACITY = 0.35;
/** Soft edge, in units, where a scoop sinks behind the rim's centre line. */
const FEATHER = 6;

/**
 * The rim opening of each vessel as fractions of its picture: the ellipse's
 * centre height (from the top) and its radii. Measured on the illustrations
 * by the prototype.
 */
export const RIM = {
  copa: { cy: 0.115, rx: 0.49, ry: 0.105 },
  vaso: { cy: 0.13, rx: 0.49, ry: 0.12 },
  canasta: { cy: 0.225, rx: 0.47, ry: 0.21 },
} as const;

type VesselPiece = keyof typeof RIM;

/** A vessel on the stage, in units: its box, its rim and whether its wall lets the scoops show through. */
export type Vessel = { piece: VesselPiece; x: number; y: number; w: number; h: number; seeThrough: boolean };

/** A piece in units: left edge, bottom edge, width (the height follows the picture). */
type Box = { key: string; piece: PieceId; x: number; y: number; w: number; z: number; opacity?: number; clip?: Vessel; sheen?: Vessel };

export const heightOf = (piece: PieceId, w: number) => (w * PIECE_SIZES[piece][1]) / PIECE_SIZES[piece][0];

/** A length in units as a CSS length in the stage's cqw. Mask layers only read alpha: `black` there is opaque, not a colour shown. */
type Len = (units: number) => string;

/** Mask layer covering the vessel's rim opening, in the coordinates of an element whose top-left is (dx, dy) from the vessel's. */
function rimLayer(v: Vessel, dx: number, dy: number, len: Len): string {
  const rim = RIM[v.piece];
  const x = dx + v.w * (0.5 - rim.rx);
  const y = dy + v.h * (rim.cy - rim.ry);
  return `radial-gradient(closest-side, black 97%, transparent 100%) ${len(x)} ${len(y)} / ${len(v.w * rim.rx * 2)} ${len(v.h * rim.ry * 2)} no-repeat`;
}

/**
 * Mask of a scoop sunk into a vessel (the prototype's rimClip): visible
 * above the rim's centre line and inside the rim opening (the part in front);
 * below that, only within the silhouette of a see-through glass (seen through
 * its wall), and not at all for an opaque waffle basket. Layers add up.
 */
export function rimClipMask(scoop: { piece: PieceId; x: number; y: number; w: number }, v: Vessel, len: Len): PieceMask {
  const scoopTop = scoop.y + heightOf(scoop.piece, scoop.w);
  const dy = scoopTop - (v.y + v.h); // the vessel's top edge, measured down from the scoop's
  const dx = v.x - scoop.x;
  const line = Math.max(0, dy + v.h * RIM[v.piece].cy);
  const layers = [
    `linear-gradient(black calc(100% - ${len(FEATHER)}), transparent) 0 0 / ${len(scoop.w)} ${len(line)} no-repeat`,
    rimLayer(v, dx, dy, len),
  ];
  if (v.seeThrough) layers.push(`url(${pieceSrc(v.piece)}) ${len(dx)} ${len(dy)} / ${len(v.w)} ${len(v.h)} no-repeat`);
  return { layers: layers.join(", ") };
}

/** Mask of the glass's faint front wall (the prototype's sheenMask): everything below the rim's centre line, minus the rim opening. */
export function sheenMask(v: Vessel, len: Len): PieceMask {
  const line = len(v.h * RIM[v.piece].cy);
  return { layers: `linear-gradient(transparent ${line}, black ${line}), ${rimLayer(v, 0, 0, len)}`, composite: "subtract" };
}

/** Where each scoop sits, for its picker's label: a basket or glass holds two side by side and one on top. */
export function scoopPosition(kind: BaseKind, index: number, scoops: number): string {
  if (kind === "basket" || kind === "glass") return ["izquierda", "derecha", "arriba, al centro"][index] ?? "";
  if (scoops === 1) return "";
  return index === 0 ? "abajo" : index === scoops - 1 ? "arriba" : "medio";
}

const CX = 200;
const FLOOR = 26;

/** Every piece of `built` and the floor shadow, in percentages of the 4:5 stage. */
export function layoutIceCream(built: BuiltIceCream): StageLayout {
  const boxes: Box[] = [];
  const scoop = (i: number) => built.flavours[i].piece;
  let top: { x: number; w: number; top: number; z: number };
  let baseW: number;
  const kind = built.base.kind;

  if (kind === "basket" || kind === "glass") {
    // Two scoops sunk into the vessel, side by side, and a third one on top in the middle, which takes the sauce,
    // toppings, crown and cherry. The lower two go in front of the vessel, clipped at its rim; the glass also
    // lets their lower part show through its wall.
    const glassy = kind === "glass";
    const piece = glassy ? "copa" : "canasta";
    const vw = glassy ? 196 : 190;
    const sw = glassy ? 100 : 104;
    const vessel: Vessel = { piece, x: CX - vw / 2, y: FLOOR, w: vw, h: heightOf(piece, vw), seeThrough: glassy };
    baseW = vw;
    boxes.push({ key: "base", piece, x: vessel.x, y: FLOOR, w: vw, z: 15 });
    if (glassy) boxes.push({ key: "base-front", piece, x: vessel.x, y: FLOOR, w: vw, z: 26, opacity: SHEEN_OPACITY, sheen: vessel });
    const low = FLOOR + vessel.h * (glassy ? 0.58 : 0.36);
    for (const i of [0, 1]) {
      if (i < built.flavours.length) boxes.push({ key: `scoop-${i}`, piece: scoop(i), x: i ? CX - 6 : CX - sw + 6, y: low, w: sw, z: 20 + i, clip: vessel });
    }
    const y = low + sw * 0.45;
    const upper = built.flavours.length > 2 ? 2 : built.flavours.length - 1;
    if (built.flavours.length > 2) boxes.push({ key: "scoop-2", piece: scoop(2), x: CX - sw / 2, y, w: sw, z: 28 });
    top = { x: CX - sw / 2, w: sw, top: (built.flavours.length > 2 ? y : low) + heightOf(scoop(upper), sw), z: 31 };
  } else if (kind === "cup") {
    // The first scoop rests on the bottom of the cup; the second sits on it and peeks over the rim.
    const gw = 166;
    const sw = 140;
    const vessel: Vessel = { piece: "vaso", x: CX - gw / 2, y: FLOOR, w: gw, h: heightOf("vaso", gw), seeThrough: true };
    baseW = gw;
    boxes.push({ key: "base", piece: "vaso", x: vessel.x, y: FLOOR, w: gw, z: 15 });
    boxes.push({ key: "base-front", piece: "vaso", x: vessel.x, y: FLOOR, w: gw, z: 26, opacity: SHEEN_OPACITY, sheen: vessel });
    let y = FLOOR + vessel.h * 0.05;
    built.flavours.forEach((f, i) => {
      if (i > 0) y += sw * 0.55;
      boxes.push({ key: `scoop-${i}`, piece: f.piece, x: CX - sw / 2, y, w: sw, z: 20 + i, clip: vessel });
    });
    top = { x: CX - sw / 2, w: sw, top: y + heightOf(scoop(built.flavours.length - 1), sw), z: 31 };
  } else {
    // Proportions of Helados.png: a scoop is 1.1× the cone's width, sinks a third into the rim, and each scoop
    // above starts 0.6 scoop-widths higher, so its frill covers the seam.
    const cw = 125;
    const sw = cw * 1.1;
    baseW = cw;
    boxes.push({ key: "base", piece: "cono-0", x: CX - cw / 2, y: FLOOR, w: cw, z: 10 });
    let y = FLOOR + heightOf("cono-0", cw) - heightOf(scoop(0), sw) * 0.33;
    built.flavours.forEach((f, i) => {
      if (i > 0) y += sw * 0.6;
      boxes.push({ key: `scoop-${i}`, piece: f.piece, x: CX - sw / 2, y, w: sw, z: 20 + i });
    });
    top = { x: CX - sw / 2, w: sw, top: y + heightOf(scoop(built.flavours.length - 1), sw), z: 30 };
  }

  // Sauce and chopped toppings are caps shaped like a scoop's dome: their top meets the top scoop's top.
  const middle = top.x + top.w / 2;
  if (built.sauce) {
    const w = top.w * 1.12;
    boxes.push({ key: "sauce", piece: built.sauce.piece, x: middle - w / 2, y: top.top - heightOf(built.sauce.piece, w) + 2, w, z: top.z + 1 });
  }
  built.toppings.forEach((t, j) => {
    const w = top.w * (1.02 + j * 0.04);
    boxes.push({ key: `topping-${t.productId}`, piece: t.piece, x: middle - w / 2, y: top.top - heightOf(t.piece, w) + 4 + j * 3, w, z: top.z + 2 + j });
  });
  let crownTop = top.top;
  if (built.crown) {
    const w = top.w * 0.92;
    const h = heightOf(built.crown.piece, w);
    const y = top.top - h * 0.32;
    boxes.push({ key: "crown", piece: built.crown.piece, x: CX - w / 2, y, w, z: 60 });
    crownTop = y + h;
  }
  if (built.cherry) {
    const w = 36;
    boxes.push({ key: "cherry", piece: built.cherry.piece, x: CX - w * 0.42, y: crownTop - heightOf(built.cherry.piece, w) * 0.32, w, z: 70 });
  }
  return fitToStage(boxes, baseW);
}

/** Scales the picture to fill the stage (up to MAX_SCALE), centred and standing on the bottom margin; masks in cqw. */
function fitToStage(boxes: readonly Box[], baseW: number): StageLayout {
  const left = Math.min(...boxes.map((b) => b.x));
  const right = Math.max(...boxes.map((b) => b.x + b.w));
  const bottom = Math.min(...boxes.map((b) => b.y));
  const topEdge = Math.max(...boxes.map((b) => b.y + heightOf(b.piece, b.w)));
  const scale = Math.min((STAGE_W - 2 * MARGIN) / (right - left), (STAGE_H - 2 * MARGIN) / (topEdge - bottom), MAX_SCALE);
  const centre = (left + right) / 2;
  const round = (n: number) => Math.round(n * 1000) / 1000;
  const pct = (n: number, of: number) => round((n / of) * 100);
  const x = (u: number) => STAGE_W / 2 + (u - centre) * scale;
  // 100cqw is the stage's width, STAGE_W units at scale 1.
  const len: Len = (u) => `${round((u * scale * 100) / STAGE_W)}cqw`;
  const pieces = boxes.map((b): PlacedPiece => {
    const mask = b.clip ? rimClipMask(b, b.clip, len) : b.sheen ? sheenMask(b.sheen, len) : undefined;
    return {
      key: b.key,
      piece: b.piece,
      left: pct(x(b.x), STAGE_W),
      bottom: pct(MARGIN + (b.y - bottom) * scale, STAGE_H),
      width: pct(b.w * scale, STAGE_W),
      z: b.z,
      ...(b.opacity === undefined ? {} : { opacity: b.opacity }),
      ...(mask ? { mask } : {}),
    };
  });
  const shadowW = baseW * 0.8;
  const shadow = { left: pct(x(CX - shadowW / 2), STAGE_W), bottom: pct(MARGIN, STAGE_H), width: pct(shadowW * scale, STAGE_W) };
  return { pieces, shadow };
}
