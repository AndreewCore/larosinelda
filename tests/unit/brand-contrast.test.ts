import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  AA_NON_TEXT,
  AA_TEXT,
  contrastRatio,
  mixSrgb,
} from "@/components/brand/contrast";
import { BRAND_COLORS, BRAND_CSS_VARS } from "@/components/brand/tokens";
import { skyAfternoonBgClass } from "@/components/site/site-styles";

const css = readFileSync(
  fileURLToPath(new URL("../../src/app/globals.css", import.meta.url)),
  "utf8",
);
const rootBlock = /:root\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";

/** Reads the raw value of a custom property declared in `:root`. */
function rawVar(name: string): string {
  const match = new RegExp(`${name}:\\s*([^;]+);`).exec(rootBlock);
  if (!match) throw new Error(`${name} is not declared in :root`);
  return match[1].trim();
}

/**
 * Resolves a theme variable to a HEX colour. Supports the only forms the theme
 * uses: a literal HEX, `var(--x)` and `color-mix(in srgb, var(--a) N%, var(--b))`.
 */
function resolve(name: string): string {
  const value = rawVar(name);
  if (/^#[0-9a-f]{6}$/i.test(value)) return value.toUpperCase();
  const ref = /^var\((--[\w-]+)\)$/.exec(value);
  if (ref) return resolve(ref[1]);
  const mix = /^color-mix\(in srgb,\s*var\((--[\w-]+)\)\s+(\d+)%,\s*var\((--[\w-]+)\)\)$/.exec(value);
  if (mix) return mixSrgb(resolve(mix[1]), resolve(mix[3]), Number(mix[2]) / 100);
  throw new Error(`Unsupported value for ${name}: ${value}`);
}

const ratio = (fg: string, bg: string) => contrastRatio(resolve(fg), resolve(bg));

describe("brand tokens", () => {
  it("globals.css declares exactly the 7 official HEX values", () => {
    for (const [key, hex] of Object.entries(BRAND_COLORS)) {
      expect(rawVar(BRAND_CSS_VARS[key as keyof typeof BRAND_COLORS]).toUpperCase()).toBe(hex);
    }
    const hexLiterals = rootBlock.match(/#[0-9a-f]{6}\b/gi) ?? [];
    expect(new Set(hexLiterals.map((h) => h.toUpperCase()))).toEqual(
      new Set(Object.values(BRAND_COLORS)),
    );
  });

  it("matches the contrast figures given by the brand review", () => {
    const c = BRAND_COLORS;
    expect(contrastRatio(c.white, c.yellow)).toBeCloseTo(1.44, 2);
    expect(contrastRatio(c.white, c.sky)).toBeCloseTo(1.82, 2);
    expect(contrastRatio(c.brownLight, c.beige)).toBeCloseTo(3.29, 2);
    expect(contrastRatio(c.red, c.beige)).toBeCloseTo(3.54, 2);
    expect(contrastRatio(c.white, c.red)).toBeCloseTo(6.25, 2);
  });

  it("forbidden pairings really fail AA, so the rules are necessary", () => {
    const c = BRAND_COLORS;
    expect(contrastRatio(c.white, c.yellow)).toBeLessThan(AA_TEXT);
    expect(contrastRatio(c.white, c.sky)).toBeLessThan(AA_TEXT);
    expect(contrastRatio(c.brownLight, c.beige)).toBeLessThan(AA_TEXT);
    expect(contrastRatio(c.red, c.beige)).toBeLessThan(AA_TEXT);
  });

  it("main brown is AA text on yellow, sky and beige", () => {
    const c = BRAND_COLORS;
    for (const bg of [c.yellow, c.sky, c.beige, c.white]) {
      expect(contrastRatio(c.brown, bg)).toBeGreaterThanOrEqual(AA_TEXT);
    }
  });

  // Every text/background pairing the shadcn components rely on.
  const textPairs: Array<[fg: string, bg: string]> = [
    ["--foreground", "--background"],
    ["--card-foreground", "--card"],
    ["--popover-foreground", "--popover"],
    ["--primary-foreground", "--primary"],
    ["--secondary-foreground", "--secondary"],
    ["--muted-foreground", "--muted"],
    ["--muted-foreground", "--background"],
    ["--accent-foreground", "--accent"],
    ["--destructive", "--background"],
    ["--sidebar-foreground", "--sidebar"],
    ["--sidebar-primary-foreground", "--sidebar-primary"],
    ["--sidebar-accent-foreground", "--sidebar-accent"],
  ];
  it.each(textPairs)("%s on %s meets AA for text", (fg, bg) => {
    expect(ratio(fg, bg)).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it("red buttons carry white text", () => {
    expect(resolve("--primary")).toBe(BRAND_COLORS.red);
    expect(resolve("--primary-foreground")).toBe(BRAND_COLORS.white);
  });

  it("text on yellow or sky surfaces is main brown", () => {
    expect(resolve("--accent")).toBe(BRAND_COLORS.yellow);
    expect(resolve("--accent-foreground")).toBe(BRAND_COLORS.brown);
    expect(resolve("--sidebar-primary")).toBe(BRAND_COLORS.yellow);
    expect(resolve("--sidebar-primary-foreground")).toBe(BRAND_COLORS.brown);
  });

  it("input borders and focus rings meet AA for UI components", () => {
    expect(ratio("--input", "--background")).toBeGreaterThanOrEqual(AA_NON_TEXT);
    expect(ratio("--ring", "--background")).toBeGreaterThanOrEqual(AA_NON_TEXT);
    expect(ratio("--sidebar-ring", "--sidebar")).toBeGreaterThanOrEqual(AA_NON_TEXT);
  });
});

describe("«Tarde de cielo», the public pages' background (D-039)", () => {
  const byVar = new Map(Object.entries(BRAND_CSS_VARS).map(([key, name]) => [name, BRAND_COLORS[key as keyof typeof BRAND_COLORS]]));
  /** Each stop of the utility's gradient as a HEX: a token or color-mix(in srgb, token N%, token). */
  const stops = [...skyAfternoonBgClass.matchAll(/color-mix\(in_srgb,var\((--[\w-]+)\)_(\d+)%,var\((--[\w-]+)\)\)|var\((--[\w-]+)\)_\d+%/g)].map((m) =>
    m[4] ? byVar.get(m[4])! : mixSrgb(byVar.get(m[1])!, byVar.get(m[3])!, Number(m[2]) / 100),
  );

  it("is the 160° diagonal of the brief: sky 35 % at 0, white at 45 %, yellow 35 % at 100 %, with tokens only", () => {
    expect(skyAfternoonBgClass).toBe(
      "bg-[linear-gradient(160deg,color-mix(in_srgb,var(--brand-sky)_35%,var(--brand-white))_0%,var(--brand-white)_45%,color-mix(in_srgb,var(--brand-yellow)_35%,var(--brand-white))_100%)]",
    );
    expect(skyAfternoonBgClass).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(stops).toHaveLength(3);
  });

  it("keeps brown and light brown text at AA on every stop", () => {
    for (const stop of stops) {
      expect(contrastRatio(BRAND_COLORS.brown, stop), stop).toBeGreaterThanOrEqual(AA_TEXT);
      expect(contrastRatio(BRAND_COLORS.brownLight, stop), stop).toBeGreaterThanOrEqual(AA_TEXT);
    }
  });
});
