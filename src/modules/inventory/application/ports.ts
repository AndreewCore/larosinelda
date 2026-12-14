import type { MOVEMENT_TYPES } from "@/db/schema/enums";
import type { RestockSuggestion } from "@/modules/inventory/domain/restock";
import type { RecipeLine } from "@/modules/inventory/domain/stock";
import type { SupplyFields, SupplyUnit } from "@/modules/inventory/domain/supply";

export type MovementType = (typeof MOVEMENT_TYPES)[number];

/** A supply as lists, forms and the ledger see it. */
export type Supply = SupplyFields & {
  id: number;
  unit: SupplyUnit;
  stockQty: number;
  /** Ledger position: also the concurrency token of stock entries. */
  lastMovementSeq: number;
  version: number;
  updatedAt: number;
};

/** A low-stock supply with its suggested restock (D-046). */
export type LowStockSupply = Supply & { restock: RestockSuggestion };

/** One row of the append-only history, with who recorded it. */
export type Movement = {
  id: number;
  supplyId: number;
  supplySeq: number;
  type: MovementType;
  direction: 1 | -1;
  quantity: number;
  balanceAfter: number;
  reason: string | null;
  saleId: number | null;
  userName: string | null;
  createdAt: number;
};

/** A recipe line with what the editor shows of its supply. */
export type RecipeItem = RecipeLine & { supplyName: string; unit: SupplyUnit; supplyActive: boolean };

/** Supplies and recipes. Bound to the database for reads or to a transaction for writes. */
export interface InventoryRepository {
  /** Every supply, by name. */
  listSupplies(): Promise<Supply[]>;
  findSupply(id: number): Promise<Supply | null>;
  /** Supplies with the given ids (missing ids are simply absent). */
  findSupplies(ids: readonly number[]): Promise<Supply[]>;
  /** A supply with the same (case-insensitive) name, other than `excludeId`. */
  findSupplyClash(name: string, excludeId?: number): Promise<{ id: number } | null>;
  insertSupply(data: SupplyFields & { unit: SupplyUnit }): Promise<number>;
  /** Applies `changes` only at `expectedVersion` and bumps it; rows updated (0 or 1). */
  updateSupply(id: number, expectedVersion: number, changes: Partial<SupplyFields>): Promise<number>;

  /** The database clock, in ms: the restock window follows the same clock as the sales. */
  now(): Promise<number>;
  /**
   * Net sale consumption per supply in [fromMs, toMs): SALE_OUT minus
   * VOID_RETURN, aggregated in SQL (D-046). Supplies with no movement are absent.
   */
  saleConsumption(fromMs: number, toMs: number): Promise<Map<number, number>>;

  /** Latest movements of a supply first (by `supply_seq`, never by time). */
  listMovements(supplyId: number, limit: number): Promise<Movement[]>;

  /** Recipe of a product, by supply name. */
  getRecipe(productId: number): Promise<RecipeItem[]>;
  /** Replaces the whole recipe of a product. The caller bumps the product version. */
  replaceRecipe(productId: number, lines: readonly RecipeLine[]): Promise<void>;
}

/** Link of a sale-driven movement to what caused it (phase 4 fills it from checkout). */
export type SaleLink = { saleId: number; saleItemId: number };

/**
 * The only writer of `supplies.stock_qty` (T10, ARCHITECTURE §9). Every call
 * changes the stock and appends its movement in the caller's transaction, with
 * `supply_seq` taken from the same UPDATE, so the ledger always reconciles.
 */
export interface InventoryLedger {
  /**
   * Adds stock (INITIAL for an opening balance, IN for a delivery). With
   * `expectedSeq`, nothing happens unless the ledger is still at that position
   * (returns null), so a stale form cannot add a delivery twice.
   */
  receive(input: {
    supplyId: number;
    quantity: number;
    type: "INITIAL" | "IN";
    reason: string | null;
    userId: number | null;
    expectedSeq?: number;
  }): Promise<Movement | null>;
  /**
   * Takes stock for a sold item (SALE_OUT). Guarded by `stock_qty >= quantity`
   * in SQL: returns null, writing nothing, when the stock does not cover it.
   */
  consume(input: { supplyId: number; quantity: number; userId: number | null } & SaleLink): Promise<Movement | null>;
  /**
   * Gives back what a SALE_OUT took (VOID_RETURN, T11): the same supply, sale,
   * item and the quantity recorded in that movement, never the current recipe.
   * `reverses_movement_id` is UNIQUE, so a movement can be reversed only once.
   * Throws if `saleOutId` is not a SALE_OUT.
   */
  reverse(input: { saleOutId: number; userId: number; reason: string }): Promise<Movement>;
}
