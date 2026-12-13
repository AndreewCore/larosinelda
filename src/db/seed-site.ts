import type { ShopInfoFields } from "@/modules/site/domain/shop-info";

/**
 * Public information of the shop seeded into `shop_info` (D-031). Only data
 * published by the shop or by public directories; sources per field in
 * D-031. Everything else stays null and the site hides it. Editable in
 * /admin/sitio, so the provisional opening time can be corrected there.
 */
export const SHOP_INFO_SEED: Omit<ShopInfoFields, "heroImageUrl" | "featuredProductId"> = {
  name: "La Rosinelda",
  tagline: "Heladería, cafetería y frutería en Ibarra desde 1988",
  about: null,
  address: "Bartolomé García 345 y Av. Teodoro Gómez, Ibarra",
  city: "Ibarra",
  phone: "(06) 264-0108",
  whatsapp: null,
  email: null,
  // Only the closing time is confirmed (Google Business); opening time and days are not published (D-031).
  openingHours: "Cierra a las 19:00",
  instagramUrl: null,
  facebookUrl: "https://www.facebook.com/rosineldaec/",
  tiktokUrl: null,
};

/** Clean photo of the Copa Frisky (client's photo shoot) used as the site's hero (D-035). */
export const HERO_IMAGE_ID = "products/copa-frisky/p1145865";
/** Stable pathname, so a re-run overwrites instead of duplicating. */
export const HERO_IMAGE_PATHNAME = "site/seed/copa-frisky.webp";
/**
 * The hero seeded before the redesign (the cover's product circles). A row
 * still holding it gets the new photo; one changed in the panel is left alone.
 */
export const LEGACY_HERO_IMAGE_PATHNAME = "site/seed/productos.webp";
/** Seeded product named on the hero photo, by category slug and name. */
export const FEATURED_PRODUCT_SEED = { categorySlug: "copas", name: "Copa Frisky" } as const;
