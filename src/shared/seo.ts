import type { Metadata, MetadataRoute } from "next";

/**
 * Search-engine policy of the site (D-031): every page is `noindex`, always.
 * The shop has not authorised indexing, so there is no switch and no sitemap.
 * Pure functions, so robots.txt, the metadata and the X-Robots-Tag header
 * follow one rule and are tested without Next.
 * Imported by next.config.ts: relative imports only.
 */

export type SeoEnv = Readonly<Record<string, string | undefined>>;

/** Staff and API areas: disallowed in robots.txt. Public pages are not, so crawlers can read their noindex. */
export const PRIVATE_PATHS = ["/admin", "/pos", "/cuenta", "/login", "/api"] as const;

export const NOINDEX_TAG = "noindex, nofollow";

/**
 * Absolute origin used by metadataBase, canonical URLs and the JSON-LD:
 * NEXT_PUBLIC_SITE_URL, else the project's *.vercel.app production domain
 * that Vercel injects, else the local server. A malformed value fails the
 * build instead of publishing bad URLs.
 */
export function resolveSiteUrl(env: SeoEnv): URL {
  const explicit = env.NEXT_PUBLIC_SITE_URL?.trim();
  const vercel = env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  const raw = explicit || (vercel ? `https://${vercel}` : "http://localhost:3000");
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`NEXT_PUBLIC_SITE_URL is not a valid absolute URL: "${raw}"`);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error(`NEXT_PUBLIC_SITE_URL must be http(s): "${raw}"`);
  return new URL(url.origin);
}

/** robots meta of every page. */
export const NOINDEX_ROBOTS: NonNullable<Metadata["robots"]> = {
  index: false,
  follow: false,
  googleBot: { index: false, follow: false },
};

/**
 * robots.txt. Public pages are never disallowed: a crawler that cannot fetch
 * them never sees their noindex and may still list the bare URL. Only the
 * staff and API areas are disallowed, and no sitemap is announced.
 */
export function buildRobots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: "/", disallow: [...PRIVATE_PATHS] } };
}

/**
 * X-Robots-Tag for every path, for next.config.ts `headers()`. It also covers
 * responses without HTML, where a robots meta cannot go (API JSON, images).
 */
export function xRobotsTagRules(): { source: string; headers: { key: string; value: string }[] }[] {
  return [{ source: "/:path*", headers: [{ key: "X-Robots-Tag", value: NOINDEX_TAG }] }];
}

export const SITE_NAME = "La Rosinelda";
export const SITE_TITLE = "La Rosinelda · Heladería en Ibarra";
export const SITE_DESCRIPTION = "Heladería La Rosinelda en Ibarra: carta de helados, copas y bebidas, promociones y contacto.";

/** Root metadata: base URL, noindex, Open Graph and Twitter Card in es_EC. */
export function buildRootMetadata(env: SeoEnv): Metadata {
  return {
    metadataBase: resolveSiteUrl(env),
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    applicationName: SITE_NAME,
    robots: NOINDEX_ROBOTS,
    openGraph: {
      type: "website",
      locale: "es_EC",
      siteName: SITE_NAME,
      title: SITE_TITLE,
      description: SITE_DESCRIPTION,
      url: "/",
    },
    twitter: { card: "summary_large_image", title: SITE_TITLE, description: SITE_DESCRIPTION },
  };
}
