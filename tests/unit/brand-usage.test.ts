import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// D-018: white text on yellow (1.44:1) or sky (1.82:1) fails AA. This scans
// every class string of the UI so no component (inventory alerts and badges
// included) pairs a yellow or sky background with white text.

const SRC = fileURLToPath(new URL("../../src", import.meta.url));
const LIGHT_BG = /\bbg-(brand-yellow|brand-sky|accent|sidebar-primary)\b/;
const WHITE_TEXT = /\btext-(white|brand-white|accent-foreground-white)\b/;

/** Every .tsx file under `dir`. */
function tsxFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return tsxFiles(path);
    return e.name.endsWith(".tsx") ? [path] : [];
  });
}

/** Class strings in a file: className="…", cn("…", …) arguments and cva variants. */
function classStrings(source: string): string[] {
  return [...source.matchAll(/"([^"\n]*\b(?:bg|text)-[^"\n]*)"/g)].map((m) => m[1]);
}

describe("brand colour usage (D-018)", () => {
  const files = tsxFiles(SRC);

  it("scans the UI, including the inventory components", () => {
    expect(files.some((f) => f.includes("components/inventory/low-stock-alert.tsx"))).toBe(true);
  });

  it.each(files.map((f) => [relative(SRC, f), f]))("%s never puts white text on yellow or sky", (_name, file) => {
    for (const classes of classStrings(readFileSync(file, "utf8"))) {
      if (LIGHT_BG.test(classes)) expect(classes, classes).not.toMatch(WHITE_TEXT);
    }
  });

  it("the low-stock alert and badge use main brown on yellow", () => {
    const alert = readFileSync(join(SRC, "components/inventory/low-stock-alert.tsx"), "utf8");
    const badge = readFileSync(join(SRC, "components/inventory/stock-badge.tsx"), "utf8");
    expect(alert).toMatch(/bg-brand-yellow[^"]*text-brand-brown/);
    expect(badge).toMatch(/bg-brand-yellow[^"]*text-brand-brown/);
  });
});
