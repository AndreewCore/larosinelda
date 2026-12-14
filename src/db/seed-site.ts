import type { ShopInfoFields } from "@/modules/site/domain/shop-info";

/** The shop's real links (D-037), confirmed by the participant; never invented. */
export const SHOP_LINKS = {
  facebookUrl: "https://www.facebook.com/rosineldaec",
  instagramUrl: "https://www.instagram.com/rosinelda_ec",
  whatsappUrl: "https://wa.me/593992579079?text=Hola%2C%20Rosinelda",
} as const;

/** Facebook link seeded before D-037; a row still holding it gets the current one. */
export const LEGACY_FACEBOOK_URL = "https://www.facebook.com/rosineldaec/";

/** Hours seeded before the shop confirmed them (only the closing time was known); the seed swaps it for the current ones. */
export const LEGACY_OPENING_HOURS = "Cierra a las 19:00";

/**
 * DEMO CONTENT (D-037): invented for the demonstration so that no public
 * field is empty. Not published by the shop; the administrator replaces it
 * in /admin/sitio. Address, phone and networks are never in this group.
 */
export const DEMO_ABOUT =
  "Desde 1988 servimos helados artesanales, copas con fruta fresca, frutas con crema y café en el centro de Ibarra. Todo se prepara cada día en la casa.";

/**
 * Public information of the shop seeded into `shop_info` (D-031, D-037).
 * Name, tagline, address, city, phone, closing time and links come from the
 * shop or public directories (sources in D-031 and D-037); `about` is demo
 * content. Email and TikTok stay null: the shop has none published and
 * contact data is never invented, so the site leaves them out.
 */
export const SHOP_INFO_SEED: Omit<ShopInfoFields, "heroImageUrl" | "featuredProductId"> = {
  name: "La Rosinelda",
  tagline: "Heladería, cafetería y frutería en Ibarra desde 1988",
  about: DEMO_ABOUT,
  address: "Bartolomé García 345 y Av. Teodoro Gómez, Ibarra",
  city: "Ibarra",
  phone: "(06) 264-0108",
  whatsappUrl: SHOP_LINKS.whatsappUrl,
  email: null,
  // Confirmed by the participant on 2026-12-13: every day from 09:00 to 19:00.
  openingHours: "Abierto todos los días de 09:00 a 19:00",
  instagramUrl: SHOP_LINKS.instagramUrl,
  facebookUrl: SHOP_LINKS.facebookUrl,
  tiktokUrl: null,
};

/**
 * Fields the seed fills on an existing row when they are null (D-037), so a
 * database seeded before shows no gap. Email and TikTok are not filled:
 * there is no real value for them.
 */
export const SHOP_INFO_FILLABLE = ["tagline", "about", "address", "city", "phone", "whatsappUrl", "openingHours", "instagramUrl", "facebookUrl"] as const;

/**
 * DEMO CONTENT (D-037): promotions invented for the demonstration, created
 * once by title. The shop has no real promotion to publish (D-031); each
 * says it is a demo, and the administrator deactivates or edits them.
 */
export const DEMO_PROMOTIONS = [
  {
    title: "Martes de copas 2 × 1",
    description: "Todos los martes, la segunda Copa Rosinelda va por cuenta de la casa. Promoción de demostración.",
    sortOrder: 10,
  },
  {
    title: "Café y waffle de la tarde",
    description: "De 15:00 a 17:00, cualquier café de la carta con un waffle a precio especial. Promoción de demostración.",
    sortOrder: 20,
  },
] as const;

/**
 * Presentation video (D-037): the client's «copa rosinelda» clip (VIDEO
 * PRODUCTOS, zip of 2026-12-11), transcoded outside the repo to 1280 × 720,
 * 4 s, no audio: H.264 MP4 (faststart) and VP9 WebM, plus a WebP poster.
 * Files in assets/videos/, uploaded by ImageStorage to site/seed/.
 */
export const SITE_VIDEO_SEED = {
  mp4: { file: "presentacion-720.mp4", pathname: "site/seed/presentacion-720.mp4", contentType: "video/mp4" },
  webm: { file: "presentacion-720.webm", pathname: "site/seed/presentacion-720.webm", contentType: "video/webm" },
  poster: { file: "presentacion-poster.webp", pathname: "site/seed/presentacion-poster.webp", contentType: "image/webp" },
} as const;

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

/** «Helado del día» the demo starts with (D-045), set only while the field is empty. */
export const DAILY_PRODUCT_SEED = { categorySlug: "copas", name: "Copa Amor", note: "Chocolate con frutillas frescas: la de hoy." } as const;
