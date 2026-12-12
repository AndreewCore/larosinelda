import { asc } from "drizzle-orm";
import { expect } from "vitest";
import { inventoryMovements, supplies } from "@/db/schema";
import type { DbExecutor } from "@/shared/db/client";

/**
 * Reconciles the whole inventory ledger (TEST_PLAN §16), ordering by
 * (supply_id, supply_seq), never by time: for every supply, supply_seq is
 * 1..n with no gaps, last_movement_seq = n, each balance_after follows from
 * the previous one, stock_qty equals the last balance, and ids grow with
 * supply_seq. Run after every integration test that touches inventory.
 */
export async function assertLedgerConsistent(db: DbExecutor): Promise<void> {
  const movements = await db.select().from(inventoryMovements).orderBy(asc(inventoryMovements.supplyId), asc(inventoryMovements.supplySeq));
  const bySupply = new Map<number, typeof movements>();
  for (const m of movements) bySupply.set(m.supplyId, [...(bySupply.get(m.supplyId) ?? []), m]);

  for (const supply of await db.select().from(supplies)) {
    const list = bySupply.get(supply.id) ?? [];
    let balance = 0;
    let lastId = 0;
    list.forEach((m, index) => {
      const where = `${supply.name} #${m.supplySeq}`;
      expect(m.supplySeq, where).toBe(index + 1);
      balance += m.direction * m.quantity;
      expect(m.balanceAfter, where).toBe(balance);
      expect(m.id, where).toBeGreaterThan(lastId);
      lastId = m.id;
    });
    expect(supply.lastMovementSeq, supply.name).toBe(list.length);
    expect(supply.stockQty, supply.name).toBe(balance);
  }
}
