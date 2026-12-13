import { cn } from "@/lib/utils";

/** The cover's loose fruits (D-031), all on one transparent 1600 × 609 sheet. */
const FRUIT_SHEET = { src: "/brand/decor/frutas.webp", width: 1600, height: 609 } as const;

/** Bounding box of each fruit on the sheet, measured on its alpha channel. */
const FRUITS = {
  strawberry: { x: 273, y: 37, w: 86, h: 112 },
  raspberry: { x: 1374, y: 64, w: 94, h: 124 },
  cherry: { x: 37, y: 446, w: 64, h: 148 },
  kiwi: { x: 1096, y: 456, w: 103, h: 107 },
} as const;

export type FruitName = keyof typeof FRUITS;

/**
 * One fruit cut from the cover's sheet, as pure decoration: no new asset is
 * needed for the redesign's fruits at the edges of the hero photo. `width` is
 * the rendered width in px; the height keeps the fruit's proportions.
 */
export function Fruit({ name, width, className }: { name: FruitName; width: number; className?: string }) {
  const box = FRUITS[name];
  const scale = width / box.w;
  return (
    <span
      aria-hidden
      data-testid="decor-fruit"
      className={cn("pointer-events-none absolute block bg-no-repeat", className)}
      style={{
        width,
        height: Math.round(box.h * scale),
        backgroundImage: `url(${FRUIT_SHEET.src})`,
        backgroundSize: `${FRUIT_SHEET.width * scale}px ${FRUIT_SHEET.height * scale}px`,
        backgroundPosition: `${-box.x * scale}px ${-box.y * scale}px`,
      }}
    />
  );
}

/** Drips of the chocolate band as [centre x, width, length] in a 1440 × 72 box. */
const DRIPS: readonly (readonly [number, number, number])[] = [
  [70, 26, 30],
  [210, 34, 50],
  [330, 22, 24],
  [470, 30, 44],
  [640, 24, 30],
  [760, 36, 56],
  [905, 22, 26],
  [1040, 30, 46],
  [1190, 24, 30],
  [1320, 34, 52],
];
const BAND = 14;

/** SVG path of the band: a strip along the top with rounded drips hanging from it. */
function dripPath(): string {
  const parts = [`M0 0 H1440 V${BAND}`];
  // Right to left along the lower edge, so each drip is drawn down its right side and back up its left.
  for (const [cx, w, len] of [...DRIPS].reverse()) {
    const r = w / 2;
    const flare = r * 0.9;
    parts.push(
      `H${cx + r + flare}`,
      `Q${cx + r} ${BAND} ${cx + r} ${BAND + flare}`,
      `V${BAND + len - r}`,
      `A${r} ${r} 0 0 1 ${cx - r} ${BAND + len - r}`,
      `V${BAND + flare}`,
      `Q${cx - r} ${BAND} ${cx - r - flare} ${BAND}`,
    );
  }
  parts.push("H0 Z");
  return parts.join(" ");
}

const DRIP_PATH = dripPath();

/**
 * Chocolate drip separator (the Vibe Pack's visual language): a brown band
 * dripping onto the colour of the section below (`belowClassName`).
 */
export function ChocolateDrip({ belowClassName }: { belowClassName: string }) {
  return (
    <div aria-hidden className={cn("leading-none", belowClassName)}>
      <svg viewBox="0 0 1440 72" preserveAspectRatio="none" className="block h-10 w-full fill-brand-brown sm:h-[72px]">
        <path d={DRIP_PATH} />
      </svg>
    </div>
  );
}
