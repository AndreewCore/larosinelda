/**
 * WCAG 2.x colour-contrast helpers, used to prove that the theme tokens built
 * on the official palette meet AA. Pure functions; no DOM access.
 */

/** Minimum contrast for normal-size text (WCAG 2.x AA). */
export const AA_TEXT = 4.5;
/** Minimum contrast for UI components and focus indicators (WCAG 2.x AA, 1.4.11). */
export const AA_NON_TEXT = 3;

type Rgb = readonly [number, number, number];

/** Parses `#RRGGBB` (case-insensitive) into its 0–255 channels. */
export function parseHex(hex: string): Rgb {
  const match = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) throw new Error(`Invalid HEX colour: ${hex}`);
  const n = Number.parseInt(match[1], 16);
  return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

/** Formats 0–255 channels back to upper-case `#RRGGBB`. */
export function toHex([r, g, b]: Rgb): string {
  return `#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

/**
 * Mixes two colours in sRGB like CSS `color-mix(in srgb, a p%, b)`.
 * @param weightA share of `a`, between 0 and 1.
 */
export function mixSrgb(a: string, b: string, weightA: number): string {
  const ca = parseHex(a);
  const cb = parseHex(b);
  const mixed = ca.map((v, i) => Math.round(v * weightA + cb[i] * (1 - weightA))) as unknown as Rgb;
  return toHex(mixed);
}

/** Relative luminance as defined by WCAG 2.x. */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHex(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contrast ratio between two colours (1–21), order-independent. */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
