import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import robots from "@/app/robots";
import { buildRobots, buildRootMetadata, NOINDEX_ROBOTS, NOINDEX_TAG, PRIVATE_PATHS, resolveSiteUrl, xRobotsTagRules } from "@/shared/seo";
import nextConfig from "../../next.config";

// D-031: the site is noindex on every path and in every environment. There is
// no switch: these tests try the old variable and production-like settings to
// prove nothing turns indexing on, and that robots.txt keeps public pages
// crawlable so the noindex is actually read.

const APP = fileURLToPath(new URL("../../src/app", import.meta.url));
const read = (path: string) => readFileSync(`${APP}/${path}`, "utf8");

/** Environments that must all yield noindex, including ones that look like "please index". */
const ENVS: Record<string, Record<string, string | undefined>> = {
  empty: {},
  production: { NODE_ENV: "production", VERCEL_ENV: "production", VERCEL_PROJECT_PRODUCTION_URL: "larosinelda.vercel.app" },
  "old switch on": { SITE_INDEXING: "allow", NEXT_PUBLIC_SITE_URL: "https://larosinelda.vercel.app" },
};

describe("noindex everywhere (D-031)", () => {
  it.each(Object.entries(ENVS))("root metadata is noindex, nofollow with env %s", (_name, env) => {
    expect(buildRootMetadata(env).robots).toEqual({ index: false, follow: false, googleBot: { index: false, follow: false } });
  });

  it("the root layout and the staff areas use that metadata", () => {
    expect(read("layout.tsx")).toMatch(/export const metadata: Metadata = buildRootMetadata\(process\.env\)/);
    expect(read("layout.tsx")).toContain('lang="es-EC"');
    for (const file of ["admin/layout.tsx", "pos/layout.tsx", "login/page.tsx"]) expect(read(file)).toMatch(/robots: NOINDEX_ROBOTS/);
    expect(NOINDEX_ROBOTS).toMatchObject({ index: false, follow: false });
  });

  it("the X-Robots-Tag header covers every path with noindex, nofollow", async () => {
    expect(xRobotsTagRules()).toEqual([{ source: "/:path*", headers: [{ key: "X-Robots-Tag", value: NOINDEX_TAG }] }]);
    expect(NOINDEX_TAG).toBe("noindex, nofollow");
    expect(await nextConfig.headers!()).toEqual(xRobotsTagRules());
  });

  it("robots.txt disallows only the staff and API areas, never the public pages, and announces no sitemap", () => {
    const result = robots();
    expect(result).toEqual(buildRobots());
    expect(result.rules).toEqual({ userAgent: "*", allow: "/", disallow: ["/admin", "/pos", "/cuenta", "/login", "/api"] });
    expect(PRIVATE_PATHS).toEqual(["/admin", "/pos", "/cuenta", "/login", "/api"]);
    expect(result.sitemap).toBeUndefined();
  });

  it("there is no sitemap route and no indexing variable anywhere in the app", () => {
    for (const file of ["sitemap.ts", "sitemap.xml", "sitemap.js"]) expect(existsSync(`${APP}/${file}`)).toBe(false);
    for (const file of ["layout.tsx", "robots.ts", "(home)/page.tsx"]) expect(read(file)).not.toContain("SITE_INDEXING");
    expect(readFileSync(fileURLToPath(new URL("../../src/shared/seo.ts", import.meta.url)), "utf8")).not.toContain("SITE_INDEXING");
  });
});

describe("site URL, Open Graph and Twitter Card", () => {
  it("metadataBase: NEXT_PUBLIC_SITE_URL first, then the *.vercel.app production domain, then localhost", () => {
    expect(resolveSiteUrl({ NEXT_PUBLIC_SITE_URL: "https://demo.example/path", VERCEL_PROJECT_PRODUCTION_URL: "x.vercel.app" }).href).toBe("https://demo.example/");
    expect(resolveSiteUrl({ VERCEL_PROJECT_PRODUCTION_URL: "larosinelda.vercel.app" }).href).toBe("https://larosinelda.vercel.app/");
    expect(resolveSiteUrl({ NEXT_PUBLIC_SITE_URL: "  " }).href).toBe("http://localhost:3000/");
    expect(() => resolveSiteUrl({ NEXT_PUBLIC_SITE_URL: "larosinelda" })).toThrow(/NEXT_PUBLIC_SITE_URL/);
    expect(() => resolveSiteUrl({ NEXT_PUBLIC_SITE_URL: "ftp://x.test" })).toThrow(/http/);
  });

  it("Open Graph in es_EC and a large-image Twitter Card; the home page declares its canonical URL", () => {
    const metadata = buildRootMetadata({ VERCEL_PROJECT_PRODUCTION_URL: "larosinelda.vercel.app" });
    expect(String(metadata.metadataBase)).toBe("https://larosinelda.vercel.app/");
    expect(metadata.openGraph).toMatchObject({ type: "website", locale: "es_EC", siteName: "La Rosinelda", url: "/" });
    expect(metadata.twitter).toMatchObject({ card: "summary_large_image" });
    expect(read("(home)/page.tsx")).toMatch(/alternates: \{ canonical: "\/" \}/); // home in the (home) route group (D-044)
    expect(existsSync(`${APP}/opengraph-image.tsx`)).toBe(true);
  });
});
