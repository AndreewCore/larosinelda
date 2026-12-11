import { sql } from "drizzle-orm";
import { check, index, integer, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";
import { createdAt, flag, updatedAt } from "./_columns";

/** Product categories (sabores, conos, copas, toppings, bebidas…). */
export const categories = sqliteTable(
  "categories",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    active: flag("active"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("categories_name_not_blank", sql`length(trim(${t.name})) > 0`),
    check(
      "categories_slug_format",
      sql`length(${t.slug}) > 0 AND ${t.slug} NOT GLOB '*[^a-z0-9-]*'`,
    ),
    check("categories_active_bool", sql`${t.active} IN (0, 1)`),
  ],
);

/**
 * Sellable products. `version` bumps whenever price, name, active flag,
 * category or recipe change, so checkout can detect stale quotes (D-011).
 */
export const products = sqliteTable(
  "products",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    categoryId: integer("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    description: text("description"),
    priceCents: integer("price_cents").notNull(),
    imageUrl: text("image_url"),
    active: flag("active"),
    version: integer("version").notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("products_category_idx").on(t.categoryId),
    unique("products_category_name_unique").on(t.categoryId, t.name),
    check("products_name_not_blank", sql`length(trim(${t.name})) > 0`),
    check("products_price_non_negative", sql`${t.priceCents} >= 0`),
    check("products_active_bool", sql`${t.active} IN (0, 1)`),
    check("products_version_positive", sql`${t.version} >= 1`),
  ],
);
