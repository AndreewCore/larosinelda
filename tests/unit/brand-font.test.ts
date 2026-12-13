import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { MYRIAD_PRO_STYLESHEET } from "@/components/brand/brand-font";

// D-018: Myriad Pro is the brand font and leads the stack; Open Sans is only the
// technical fallback. The commercial font file must never enter this public repository.

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const css = readFileSync(`${ROOT}src/app/globals.css`, "utf8");

/** Value of a CSS custom property declared in globals.css. */
const prop = (name: string) => css.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1].trim();

describe("brand font (D-018)", () => {
  it("declares Myriad Pro under its desktop and Adobe Fonts names as the family token", () => {
    expect(prop("--font-brand")).toBe('"Myriad Pro", "myriad-pro"');
  });

  it.each(["--font-sans", "--font-heading"])("%s starts with Myriad Pro and falls back to Open Sans", (name) => {
    const stack = prop(name)!.split(",").map((s) => s.trim());
    expect(stack[0]).toBe("var(--font-brand)");
    expect(stack[1]).toBe("var(--font-open-sans)");
  });

  it("loads no stylesheet until the licence path is chosen, and only over https when it is", () => {
    if (MYRIAD_PRO_STYLESHEET === null) return;
    expect(new URL(MYRIAD_PRO_STYLESHEET).protocol).toBe("https:");
  });

  it("no Myriad Pro font file is tracked by git", () => {
    const tracked = execFileSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8" }).split("\n");
    expect(tracked.filter((f) => /myriad/i.test(f) && /\.(otf|ttf|woff2?)$/i.test(f))).toEqual([]);
  });
});
