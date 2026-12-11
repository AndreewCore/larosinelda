import { sql } from "drizzle-orm";
import { check, index, integer, sqliteTable, unique } from "drizzle-orm/sqlite-core";
import { products } from "./catalog";
import { supplies } from "./inventory";

/** Recipe of a product: how much of each supply one unit consumes (M5). */
export const recipeItems = sqliteTable(
  "recipe_items",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    supplyId: integer("supply_id")
      .notNull()
      .references(() => supplies.id, { onDelete: "restrict" }),
    quantity: integer("quantity").notNull(),
  },
  (t) => [
    unique("recipe_items_product_supply_unique").on(t.productId, t.supplyId),
    index("recipe_items_supply_idx").on(t.supplyId),
    check("recipe_items_quantity_positive", sql`${t.quantity} > 0`),
  ],
);
