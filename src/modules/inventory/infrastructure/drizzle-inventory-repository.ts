import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { inventoryMovements, recipeItems, supplies, users } from "@/db/schema";
import { DB_NOW_MS } from "@/db/schema/_columns";
import type { InventoryRepository, Movement, RecipeItem, Supply } from "@/modules/inventory/application/ports";
import type { RecipeLine } from "@/modules/inventory/domain/stock";
import type { SupplyFields, SupplyUnit } from "@/modules/inventory/domain/supply";
import type { DbExecutor } from "@/shared/db/client";

export const supplyColumns = {
  id: supplies.id,
  name: supplies.name,
  unit: supplies.unit,
  stockQty: supplies.stockQty,
  minStock: supplies.minStock,
  lastMovementSeq: supplies.lastMovementSeq,
  active: supplies.active,
  version: supplies.version,
  updatedAt: supplies.updatedAt,
};

export const movementColumns = {
  id: inventoryMovements.id,
  supplyId: inventoryMovements.supplyId,
  supplySeq: inventoryMovements.supplySeq,
  type: inventoryMovements.type,
  direction: inventoryMovements.direction,
  quantity: inventoryMovements.quantity,
  balanceAfter: inventoryMovements.balanceAfter,
  reason: inventoryMovements.reason,
  saleId: inventoryMovements.saleId,
  userName: users.name,
  createdAt: inventoryMovements.createdAt,
};

/** Supplies, movement history and recipes through Drizzle; pass a transaction to write in a unit of work. */
export class DrizzleInventoryRepository implements InventoryRepository {
  constructor(private readonly db: DbExecutor) {}

  async now(): Promise<number> {
    const [row] = await this.db.all<{ now: number }>(sql`SELECT ${DB_NOW_MS} AS now`);
    return row.now;
  }

  async saleConsumption(fromMs: number, toMs: number): Promise<Map<number, number>> {
    // A voided sale returns its supplies (VOID_RETURN): netting it keeps an annulled order from inflating the need.
    const rows = await this.db.all<{ supplyId: number; consumed: number }>(sql`
      SELECT supply_id AS supplyId,
             sum(CASE type WHEN 'SALE_OUT' THEN quantity ELSE -quantity END) AS consumed
      FROM inventory_movements
      WHERE type IN ('SALE_OUT', 'VOID_RETURN') AND created_at >= ${fromMs} AND created_at < ${toMs}
      GROUP BY supply_id`);
    return new Map(rows.map((r) => [Number(r.supplyId), Math.max(0, Number(r.consumed))]));
  }

  async listSupplies(): Promise<Supply[]> {
    return this.db.select(supplyColumns).from(supplies).orderBy(asc(supplies.name));
  }

  async findSupply(id: number): Promise<Supply | null> {
    const [row] = await this.db.select(supplyColumns).from(supplies).where(eq(supplies.id, id)).limit(1);
    return row ?? null;
  }

  async findSupplies(ids: readonly number[]): Promise<Supply[]> {
    if (ids.length === 0) return [];
    return this.db.select(supplyColumns).from(supplies).where(inArray(supplies.id, [...ids]));
  }

  async findSupplyClash(name: string, excludeId?: number): Promise<{ id: number } | null> {
    // lower() folds ASCII only, which covers the supply names (as in the catalogue, D-021).
    const clash = sql`lower(${supplies.name}) = lower(${name})`;
    const [row] = await this.db
      .select({ id: supplies.id })
      .from(supplies)
      .where(excludeId === undefined ? clash : and(clash, ne(supplies.id, excludeId)))
      .limit(1);
    return row ?? null;
  }

  async insertSupply(data: SupplyFields & { unit: SupplyUnit }): Promise<number> {
    const [row] = await this.db.insert(supplies).values(data).returning({ id: supplies.id });
    return row.id;
  }

  async updateSupply(id: number, expectedVersion: number, changes: Partial<SupplyFields>): Promise<number> {
    const result = await this.db
      .update(supplies)
      .set({ ...changes, version: sql`${supplies.version} + 1`, updatedAt: DB_NOW_MS })
      // Guarded by version so a concurrent edit is never silently overwritten.
      .where(and(eq(supplies.id, id), eq(supplies.version, expectedVersion)))
      .run();
    return result.rowsAffected;
  }

  async listMovements(supplyId: number, limit: number): Promise<Movement[]> {
    const rows = await this.db
      .select(movementColumns)
      .from(inventoryMovements)
      .leftJoin(users, eq(users.id, inventoryMovements.userId))
      .where(eq(inventoryMovements.supplyId, supplyId))
      .orderBy(desc(inventoryMovements.supplySeq))
      .limit(limit);
    return rows as Movement[];
  }

  async getRecipe(productId: number): Promise<RecipeItem[]> {
    return this.db
      .select({
        supplyId: recipeItems.supplyId,
        quantity: recipeItems.quantity,
        supplyName: supplies.name,
        unit: supplies.unit,
        supplyActive: supplies.active,
      })
      .from(recipeItems)
      .innerJoin(supplies, eq(supplies.id, recipeItems.supplyId))
      .where(eq(recipeItems.productId, productId))
      .orderBy(asc(supplies.name));
  }

  async replaceRecipe(productId: number, lines: readonly RecipeLine[]): Promise<void> {
    // recipe_items is current configuration, not history: past sales keep their
    // own movements, so replacing the rows loses nothing (T11 returns what was taken).
    await this.db.delete(recipeItems).where(eq(recipeItems.productId, productId));
    if (lines.length > 0) {
      await this.db.insert(recipeItems).values(lines.map((l) => ({ productId, supplyId: l.supplyId, quantity: l.quantity })));
    }
  }
}
