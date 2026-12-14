/**
 * Public information of the shop (M8) and how the site derives links and
 * structured data from it. Pure: no framework, ORM or validation library.
 * Every field but the name may be null, and the site hides what is null
 * (only confirmed data is seeded, D-031).
 */

export type ShopInfoFields = {
  name: string;
  tagline: string | null;
  about: string | null;
  address: string | null;
  city: string | null;
  phone: string | null;
  /** https://wa.me/… chat link (D-037). */
  whatsappUrl: string | null;
  email: string | null;
  openingHours: string | null;
  instagramUrl: string | null;
  facebookUrl: string | null;
  tiktokUrl: string | null;
  heroImageUrl: string | null;
  /** Product named on the hero photo with its current price (D-035). */
  featuredProductId: number | null;
};

export type ShopInfo = ShopInfoFields & { updatedAt: number };

/**
 * Presentation video of the home page (D-037), stored by ImageStorage: two
 * renditions (WebM first, MP4 for Safari) and its WebP poster. Set by the
 * seed, not by the panel form, so it is not part of ShopInfoFields.
 */
export type SiteVideo = { mp4Url: string; webmUrl: string; posterUrl: string };

/**
 * Links the panel accepts, with the only hosts each URL may point to (D-037):
 * a typo or a look-alike domain is refused instead of published.
 */
export const SOCIAL_HOSTS = {
  instagramUrl: ["instagram.com"],
  facebookUrl: ["facebook.com"],
  whatsappUrl: ["wa.me"],
  tiktokUrl: ["tiktok.com"],
} as const satisfies Partial<Record<keyof ShopInfoFields, readonly string[]>>;

/**
 * Whether `url` is https on one of `hosts` or a subdomain of it
 * (www.instagram.com), with no credentials and no explicit port, which a
 * real profile link never carries and a disguised one might.
 */
export function isUrlOnHost(url: string, hosts: readonly string[]): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:" || parsed.username !== "" || parsed.password !== "" || parsed.port !== "") return false;
  return hosts.some((h) => parsed.hostname === h || parsed.hostname.endsWith(`.${h}`));
}

/** `tel:` link of a phone written with spaces, dashes or parentheses. */
export function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}

/** True when the contact section has anything to show besides the name. */
export function hasContact(info: ShopInfoFields): boolean {
  return [info.address, info.city, info.phone, info.whatsappUrl, info.email, info.openingHours, info.instagramUrl, info.facebookUrl, info.tiktokUrl].some(
    (v) => v !== null,
  );
}

type JsonLd = Record<string, unknown>;

/**
 * schema.org IceCreamShop built only from fields that exist: a null field is
 * omitted, never filled with a guess. Opening hours stay out because the
 * panel stores free text, not schema.org's `Mo-Sa 10:00-19:00` syntax.
 */
export function buildIceCreamShopJsonLd(info: ShopInfoFields, siteUrl: string): JsonLd {
  const address: JsonLd = {};
  if (info.address) address.streetAddress = info.address;
  if (info.city) address.addressLocality = info.city;
  const sameAs = [info.instagramUrl, info.facebookUrl, info.tiktokUrl].filter((v): v is string => v !== null);
  const jsonLd: JsonLd = { "@context": "https://schema.org", "@type": "IceCreamShop", name: info.name, url: siteUrl };
  const description = info.about ?? info.tagline;
  if (description) jsonLd.description = description;
  // Local storage gives a root-relative URL; JSON-LD needs it absolute.
  if (info.heroImageUrl) jsonLd.image = new URL(info.heroImageUrl, siteUrl).href;
  if (info.phone) jsonLd.telephone = info.phone;
  if (info.email) jsonLd.email = info.email;
  if (Object.keys(address).length > 0) jsonLd.address = { "@type": "PostalAddress", ...address };
  if (sameAs.length > 0) jsonLd.sameAs = sameAs;
  return jsonLd;
}

/** JSON for an inline `<script type="application/ld+json">`: `<` escaped so a value cannot close the tag. */
export function serializeJsonLd(value: JsonLd): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

/**
 * Where the shop is (Google Maps place «Rosinelda», confirmed by the
 * participant on 2026-12-13): its pin for the footer's map and its place page
 * for «Cómo llegar».
 */
export const SHOP_LOCATION = {
  latitude: 0.342831,
  longitude: -78.1209187,
  placeUrl: "https://www.google.com/maps/place/Rosinelda/@0.342831,-78.1209187,17z/data=!3m1!4b1!4m6!3m5!1s0x8e2a3ccf40c97e49:0xdd119ac7229ec005!8m2!3d0.342831!4d-78.1209187!16s%2Fg%2F11cm631129",
  embedUrl: "https://maps.google.com/maps?q=0.342831,-78.1209187+(Rosinelda)&z=17&hl=es&output=embed",
} as const;

/** «Cómo llegar»: the shop's Google Maps place, when the shop shows an address at all. */
export function mapsHref(shop: Pick<ShopInfoFields, "address" | "city">): string | null {
  return shop.address || shop.city ? SHOP_LOCATION.placeUrl : null;
}
