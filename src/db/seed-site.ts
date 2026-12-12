import type { ShopInfoFields } from "@/modules/site/domain/shop-info";

/**
 * Public information of the shop seeded into `shop_info` (D-031). Only data
 * published by the shop or by public directories; sources per field in
 * D-031. Everything else stays null and the site hides it. Editable in
 * /admin/sitio, so the provisional opening time can be corrected there.
 */
export const SHOP_INFO_SEED: Omit<ShopInfoFields, "heroImageUrl"> = {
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

/** Product circles of the client's cover (assets/images/manifest.json, transparent) used as the site's hero. */
export const HERO_IMAGE_ID = "sites/productos/principal";
/** Stable pathname, so a re-run overwrites instead of duplicating. */
export const HERO_IMAGE_PATHNAME = "site/seed/productos.webp";
