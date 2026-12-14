import { sql } from "drizzle-orm";
import { check, index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { createdAt, flag, updatedAt } from "./_columns";
import { users } from "./access";
import { products } from "./catalog";

/** Single-row business settings. `version` bumps on every change (D-011). */
export const settings = sqliteTable(
  "settings",
  {
    id: integer("id").primaryKey(),
    ivaRateBp: integer("iva_rate_bp").notNull().default(1500),
    version: integer("version").notNull().default(1),
    updatedAt: updatedAt(),
    updatedBy: integer("updated_by").references(() => users.id),
  },
  (t) => [
    check("settings_single_row", sql`${t.id} = 1`),
    check("settings_iva_rate_range", sql`${t.ivaRateBp} BETWEEN 0 AND 10000`),
    check("settings_version_positive", sql`${t.version} >= 1`),
  ],
);

/** Single-row public information of the shop, edited from the admin panel (M8). */
export const shopInfo = sqliteTable(
  "shop_info",
  {
    id: integer("id").primaryKey(),
    name: text("name").notNull(),
    tagline: text("tagline"),
    about: text("about"),
    address: text("address"),
    /** City shown on the site and in the JSON-LD address (D-031); separate from the street address. */
    city: text("city"),
    phone: text("phone"),
    /**
     * https://wa.me/… chat link (D-037). It replaced the bare `whatsapp`
     * number of v1.0.0, which 0006 kept (expand) and 0007 drops (contract,
     * D-038).
     */
    whatsappUrl: text("whatsapp_url"),
    email: text("email"),
    openingHours: text("opening_hours"),
    instagramUrl: text("instagram_url"),
    facebookUrl: text("facebook_url"),
    tiktokUrl: text("tiktok_url"),
    heroImageUrl: text("hero_image_url"),
    /** Product named on the hero photo with its live price (D-035); null shows the photo alone. Products are never deleted, only deactivated. */
    featuredProductId: integer("featured_product_id").references(() => products.id),
    /**
     * Presentation video of the home page (D-037): MP4 (H.264) and WebM
     * renditions plus a WebP poster, all stored by ImageStorage. Set by the
     * seed from the client's zip; null hides the section.
     */
    videoMp4Url: text("video_mp4_url"),
    videoWebmUrl: text("video_webm_url"),
    videoPosterUrl: text("video_poster_url"),
    /** «Helado del día» (D-045): a product the admin highlights on the home page, with an optional short note; null hides the card. */
    dailyProductId: integer("daily_product_id").references(() => products.id),
    dailyNote: text("daily_note"),
    updatedAt: updatedAt(),
    updatedBy: integer("updated_by").references(() => users.id),
  },
  (t) => [
    check("shop_info_single_row", sql`${t.id} = 1`),
    check("shop_info_name_not_blank", sql`length(trim(${t.name})) > 0`),
  ],
);

/** Promotions shown on the public site (M8). */
export const promotions = sqliteTable(
  "promotions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    title: text("title").notNull(),
    description: text("description"),
    imageUrl: text("image_url"),
    startsAt: integer("starts_at"),
    endsAt: integer("ends_at"),
    active: flag("active"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("promotions_active_idx").on(t.active, t.sortOrder),
    check("promotions_title_not_blank", sql`length(trim(${t.title})) > 0`),
    check("promotions_active_bool", sql`${t.active} IN (0, 1)`),
    check(
      "promotions_window_order",
      sql`${t.startsAt} IS NULL OR ${t.endsAt} IS NULL OR ${t.endsAt} >= ${t.startsAt}`,
    ),
  ],
);
