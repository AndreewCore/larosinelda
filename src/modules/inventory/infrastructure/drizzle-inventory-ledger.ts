import { and, eq, gte, sql, type SQL } from "drizzle-orm";
import { inventoryMovements, supplies, users } from "@/db/schema";
import { DB_NOW_MS } from "@/db/schema/_columns";
import type { InventoryLedger, Movement, MovementType } from "@/modules/inventory/application/ports";
import type { Tx } from "@/shared/db/client";
import { movementColumns } from "./drizzle-inventory-repository";

type Change = {
  supplyId: number;
  quantity: number;
  direction: 1 | -1;
  type: MovementType;
  reason: string | null;
  userId: number | null;
  saleId?: number;
  saleItemId?: number;
  reversesMovementId?: number;
  /** Extra condition the UPDATE must meet (stock or ledger position); no row → nothing written. */
  guard?: SQL;
};

/**
 * InventoryLedger over Drizzle, bound to the caller's transaction (it takes a
 * `Tx`, never the database, so it cannot write outside a unit of work).
 */
export class DrizzleInventoryLedger implements InventoryLedger {
  constructor(private readonly tx: Tx) {}

  receive(input: Parameters<InventoryLedger["receive"]>[0]): Promise<Movement | null> {
    return this.apply({
      ...input,
      direction: 1,
      guard: input.expectedSeq === undefined ? undefined : eq(supplies.lastMovementSeq, input.expectedSeq),
    });
  }

  consume(input: Parameters<InventoryLedger["consume"]>[0]): Promise<Movement | null> {
    return this.apply({ ...input, type: "SALE_OUT", reason: null, direction: -1, guard: gte(supplies.stockQty, input.quantity) });
  }

  async reverse(input: Parameters<InventoryLedger["reverse"]>[0]): Promise<Movement> {
    const [original] = await this.tx.select().from(inventoryMovements).where(eq(inventoryMovements.id, input.saleOutId));
    if (!original || original.type !== "SALE_OUT" || original.saleId === null || original.saleItemId === null) {
      throw new Error(`movement ${input.saleOutId} is not a SALE_OUT`);
    }
    // Adding stock has no guard to fail: the row always exists, so a null here is a broken invariant.
    const movement = await this.apply({
      supplyId: original.supplyId,
      quantity: original.quantity,
      direction: 1,
      type: "VOID_RETURN",
      reason: input.reason,
      userId: input.userId,
      saleId: original.saleId,
      saleItemId: original.saleItemId,
      reversesMovementId: original.id,
    });
    if (!movement) throw new Error(`supply ${original.supplyId} vanished while reversing movement ${original.id}`);
    return movement;
  }

  /**
   * One stock change: the UPDATE moves the stock and takes the next
   * `supply_seq` in the same statement (under the write lock, so it is
   * consecutive), then the movement records that exact position and balance.
   */
  private async apply(change: Change): Promise<Movement | null> {
    const where = and(eq(supplies.id, change.supplyId), change.guard);
    const [after] = await this.tx
      .update(supplies)
      .set({
        stockQty: sql`${supplies.stockQty} + ${change.direction * change.quantity}`,
        lastMovementSeq: sql`${supplies.lastMovementSeq} + 1`,
        updatedAt: DB_NOW_MS,
      })
      .where(where)
      .returning({ stockQty: supplies.stockQty, seq: supplies.lastMovementSeq });
    if (!after) return null;

    const [inserted] = await this.tx
      .insert(inventoryMovements)
      .values({
        supplyId: change.supplyId,
        supplySeq: after.seq,
        type: change.type,
        direction: change.direction,
        quantity: change.quantity,
        balanceAfter: after.stockQty,
        reason: change.reason,
        userId: change.userId,
        saleId: change.saleId ?? null,
        saleItemId: change.saleItemId ?? null,
        reversesMovementId: change.reversesMovementId ?? null,
      })
      .returning({ id: inventoryMovements.id });
    const [movement] = await this.tx
      .select(movementColumns)
      .from(inventoryMovements)
      .leftJoin(users, eq(users.id, inventoryMovements.userId))
      .where(eq(inventoryMovements.id, inserted.id));
    return movement as Movement;
  }
}
