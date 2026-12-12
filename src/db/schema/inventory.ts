import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  unique,
  type AnySQLiteColumn,
} from "drizzle-orm/sqlite-core";
import { createdAt, flag, sqlList, updatedAt } from "./_columns";
import { users } from "./access";
import { MOVEMENT_TYPES, SUPPLY_UNITS } from "./enums";
import { saleItems, sales } from "./sales";

/**
 * Supplies (insumos) in an integer base unit. `stock_qty` is written only by
 * the InventoryLedger, together with a movement (T10, D-012). `version` bumps
 * when name, minimum or active change, so two admins never overwrite each
 * other's edit (D-024); stock has its own token, `last_movement_seq`.
 */
export const supplies = sqliteTable(
  "supplies",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull().unique(),
    unit: text("unit", { enum: SUPPLY_UNITS }).notNull(),
    stockQty: integer("stock_qty").notNull().default(0),
    minStock: integer("min_stock").notNull().default(0),
    lastMovementSeq: integer("last_movement_seq").notNull().default(0),
    active: flag("active"),
    version: integer("version").notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("supplies_name_not_blank", sql`length(trim(${t.name})) > 0`),
    check("supplies_unit_check", sql`${t.unit} IN (${sqlList(SUPPLY_UNITS)})`),
    check("supplies_stock_non_negative", sql`${t.stockQty} >= 0`),
    check("supplies_min_stock_non_negative", sql`${t.minStock} >= 0`),
    check("supplies_last_movement_seq_non_negative", sql`${t.lastMovementSeq} >= 0`),
    check("supplies_active_bool", sql`${t.active} IN (0, 1)`),
    check("supplies_version_positive", sql`${t.version} >= 1`),
  ],
);

/**
 * Append-only inventory ledger (UPDATE/DELETE blocked by triggers). Ordered per
 * supply by `supply_seq`, never by `created_at`.
 */
export const inventoryMovements = sqliteTable(
  "inventory_movements",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    supplyId: integer("supply_id")
      .notNull()
      .references(() => supplies.id),
    supplySeq: integer("supply_seq").notNull(),
    type: text("type", { enum: MOVEMENT_TYPES }).notNull(),
    direction: integer("direction").notNull(),
    quantity: integer("quantity").notNull(),
    balanceAfter: integer("balance_after").notNull(),
    saleId: integer("sale_id").references(() => sales.id),
    saleItemId: integer("sale_item_id").references(() => saleItems.id),
    reversesMovementId: integer("reverses_movement_id")
      .unique()
      .references((): AnySQLiteColumn => inventoryMovements.id),
    reason: text("reason"),
    userId: integer("user_id").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    unique("inventory_movements_supply_seq_unique").on(t.supplyId, t.supplySeq),
    index("inventory_movements_sale_idx").on(t.saleId),
    check("inventory_movements_type_check", sql`${t.type} IN (${sqlList(MOVEMENT_TYPES)})`),
    check("inventory_movements_direction_check", sql`${t.direction} IN (1, -1)`),
    check("inventory_movements_quantity_positive", sql`${t.quantity} > 0`),
    check("inventory_movements_balance_non_negative", sql`${t.balanceAfter} >= 0`),
    check("inventory_movements_supply_seq_positive", sql`${t.supplySeq} >= 1`),
    check(
      "inventory_movements_sale_out_shape",
      sql`${t.type} <> 'SALE_OUT' OR (${t.saleId} IS NOT NULL AND ${t.saleItemId} IS NOT NULL AND ${t.direction} = -1)`,
    ),
    check(
      "inventory_movements_void_return_shape",
      sql`${t.type} <> 'VOID_RETURN' OR (${t.reversesMovementId} IS NOT NULL AND ${t.saleId} IS NOT NULL AND ${t.direction} = 1)`,
    ),
    check(
      "inventory_movements_reverses_only_void_return",
      sql`${t.reversesMovementId} IS NULL OR ${t.type} = 'VOID_RETURN'`,
    ),
    check(
      "inventory_movements_sale_link_only_sale_types",
      sql`(${t.saleId} IS NULL AND ${t.saleItemId} IS NULL) OR ${t.type} IN ('SALE_OUT', 'VOID_RETURN')`,
    ),
    check(
      "inventory_movements_adjust_reason",
      sql`${t.type} <> 'ADJUST' OR (${t.reason} IS NOT NULL AND length(trim(${t.reason})) > 0)`,
    ),
    check(
      "inventory_movements_inbound_direction",
      sql`${t.type} NOT IN ('INITIAL', 'IN') OR ${t.direction} = 1`,
    ),
  ],
);
