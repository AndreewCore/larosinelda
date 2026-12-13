import { cn } from "@/lib/utils";

/*
 * Class recipes of the public site's «bold warm» look (D-035): 3 px brown
 * outlines, offset brown or red shadows, 30–36 px radii and pill buttons.
 * Only the brand tokens of D-018 appear here; nothing is rotated.
 */

/** Offset shadow in brown or red; smaller on phones so cards keep their width. */
export const shadow = {
  brown: "shadow-[5px_5px_0_var(--brand-brown)] sm:shadow-[8px_8px_0_var(--brand-brown)]",
  red: "shadow-[5px_5px_0_var(--brand-red)] sm:shadow-[8px_8px_0_var(--brand-red)]",
  brownLarge: "shadow-[6px_6px_0_var(--brand-brown)] sm:shadow-[12px_12px_0_var(--brand-brown)]",
  redLarge: "shadow-[6px_6px_0_var(--brand-red)] sm:shadow-[12px_12px_0_var(--brand-red)]",
} as const;

/** Outlined card; the background (and its text colour) is chosen by the caller. */
export const cardClass = "rounded-[30px] border-3 border-brand-brown";

/** Small uppercase label above a title. */
export const eyebrowClass = "font-heading text-xs font-extrabold tracking-[0.2em] uppercase";

/** Price on a yellow pill: brown text, the only legible colour on yellow (D-018). */
export const pricePillClass =
  "shrink-0 rounded-full border-3 border-brand-brown bg-brand-yellow px-3 py-0.5 font-heading font-extrabold text-brand-brown tabular-nums";

/** Outlined label pill (tags, category chips) on a light background with brown text. */
export function tagClass(tone: "white" | "yellow" | "beige" = "white"): string {
  const bg = { white: "bg-brand-white", yellow: "bg-brand-yellow", beige: "bg-brand-beige" }[tone];
  return cn("inline-flex items-center rounded-full border-3 border-brand-brown px-4 py-1.5 font-heading text-xs font-extrabold tracking-[0.15em] text-brand-brown uppercase", bg);
}

type ButtonTone = "red" | "yellow" | "white" | "brown";

/**
 * Pill link styled as a button. Red and brown carry white text, yellow and
 * white carry brown (D-018); `shadowTone` adds the offset shadow.
 */
export function pillButtonClass(tone: ButtonTone, shadowTone?: "brown" | "red" | "yellow"): string {
  const colours = {
    red: "bg-brand-red text-brand-white hover:bg-brand-red/90",
    yellow: "bg-brand-yellow text-brand-brown hover:bg-brand-yellow/85",
    white: "bg-brand-white text-brand-brown hover:bg-muted",
    brown: "bg-brand-brown text-brand-white hover:bg-brand-brown/90",
  }[tone];
  const offset = shadowTone ? { brown: "shadow-[4px_4px_0_var(--brand-brown)]", red: "shadow-[4px_4px_0_var(--brand-red)]", yellow: "shadow-[4px_4px_0_var(--brand-yellow)]" }[shadowTone] : "";
  return cn(
    "inline-flex min-h-12 items-center justify-center gap-2 rounded-full border-3 border-brand-brown px-6 font-heading text-base font-extrabold outline-none",
    "transition-transform focus-visible:ring-3 focus-visible:ring-ring/50 active:translate-x-0.5 active:translate-y-0.5 motion-reduce:transition-none",
    colours,
    offset,
  );
}

/**
 * «Tarde de cielo» (D-039, the participant's proposal 6): the public pages'
 * background, a very diluted diagonal from sky blue through white to yellow.
 * Built from the D-018 tokens with color-mix, no HEX and no new colour in
 * :root; cards keep their own white. The panel and the till do not use it.
 * tests/unit/brand-contrast.test.ts checks the text contrast on every stop.
 */
export const skyAfternoonBgClass =
  "bg-[linear-gradient(160deg,color-mix(in_srgb,var(--brand-sky)_35%,var(--brand-white))_0%,var(--brand-white)_45%,color-mix(in_srgb,var(--brand-yellow)_35%,var(--brand-white))_100%)]";

/** Width and side padding shared by every band of the public site. */
export const containerClass = "mx-auto w-full max-w-[1344px] px-4 sm:px-8 lg:px-12";
