import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { BRAND_FONT_PATHNAME, BRAND_FONT_URL } from "@/components/brand/brand-font";
import { drawerLinkClass } from "@/components/brand/interaction/drawer-styles";
import { eyebrowClass, pillButtonClass, pricePillClass, tagClass } from "@/components/site/site-styles";
import { blobStoreHost } from "@/shared/images/adapters";

// D-018: Myriad Pro Bold is the mandatory brand font, served from the project's
// own Blob store, never from this public repository; Open Sans sets running
// text and is the fallback in every stack.

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const css = readFileSync(`${ROOT}src/app/globals.css`, "utf8");

/** Value of a CSS custom property declared in globals.css. */
const prop = (name: string) => css.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1].trim();
/** The stack of a font token, one family per entry. */
const stack = (name: string) => prop(name)!.split(",").map((s) => s.trim());
const fontFace = css.match(/@font-face\s*{([^}]*)}/)?.[1] ?? "";

describe("brand font (D-018)", () => {
  it("the family token is Myriad Pro; headings use it with Open Sans as fallback, running text uses Open Sans", () => {
    expect(prop("--font-brand")).toBe('"Myriad Pro"');
    expect(stack("--font-heading").slice(0, 2)).toEqual(["var(--font-brand)", "var(--font-open-sans)"]);
    expect(stack("--font-sans")[0]).toBe("var(--font-open-sans)");
    expect(css).toMatch(/h1, h2, h3, h4, h5, h6 {\s*font-family: var\(--font-heading\);/);
  });

  it("@font-face declares Myriad Pro Bold from the font URL on our Blob store, as WOFF2, with swap", () => {
    expect(fontFace).toContain('font-family: "Myriad Pro";');
    expect(fontFace).toContain(`src: url("${BRAND_FONT_URL}") format("woff2");`);
    expect(fontFace).toContain("font-weight: 700;");
    expect(fontFace).toContain("font-display: swap;"); // with the host down, Open Sans keeps the text readable
  });

  it("the font URL is https on a public Blob store host, at the fixed pathname, and on our own store when BLOB_STORE_ID is known", () => {
    const url = new URL(BRAND_FONT_URL);
    expect(url.protocol).toBe("https:");
    expect(url.hostname).toMatch(/^[a-z0-9]+\.public\.blob\.vercel-storage\.com$/);
    expect(url.pathname).toBe(`/${BRAND_FONT_PATHNAME}`);
    const own = blobStoreHost(process.env.BLOB_STORE_ID);
    if (own) expect(url.hostname).toBe(own);
  });

  it("menus, buttons, prices and labels of the site use the heading token", () => {
    const recipes = [eyebrowClass, pricePillClass, tagClass(), pillButtonClass("red"), pillButtonClass("yellow"), drawerLinkClass(false), drawerLinkClass(true)];
    for (const classes of recipes) expect(classes.split(" "), classes).toContain("font-heading");
  });

  it("no Myriad Pro font file is tracked by git", () => {
    const tracked = execFileSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8" }).split("\n");
    expect(tracked.filter((f) => /myriad/i.test(f) && /\.(otf|ttf|woff2?)$/i.test(f))).toEqual([]);
  });
});
