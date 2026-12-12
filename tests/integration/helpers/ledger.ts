import { asc, eq } from "drizzle-orm";
import { expect } from "vitest";
import { inventoryMovements, sales, supplies } from "@/db/schema";
import type { DbExecutor } from "@/shared/db/client";

/**
 * Reconciles the whole inventory ledger (TEST_PLAN §16), ordering by
 * (supply_id, supply_seq), never by time: for every supply, supply_seq is
 * 1..n with no gaps, last_movement_seq = n, each balance_after follows from
 * the previous one, stock_qty equals the last balance, and ids grow with
 * supply_seq. Reversals (T11): every VOID_RETURN mirrors its SALE_OUT (same
 * supply, sale, item and quantity) of a VOIDED sale, no SALE_OUT is reversed
 * twice, and every SALE_OUT of a VOIDED sale is reversed (and of a COMPLETED
 * sale, none is). Run after every integration test that touches inventory.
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

  const byId = new Map(movements.map((m) => [m.id, m]));
  const saleStatus = new Map((await db.select({ id: sales.id, status: sales.status }).from(sales)).map((s) => [s.id, s.status]));
  const reversed = new Set<number>();
  for (const r of movements.filter((m) => m.type === "VOID_RETURN")) {
    const original = byId.get(r.reversesMovementId!);
    const where = `VOID_RETURN ${r.id}`;
    expect(original?.type, where).toBe("SALE_OUT");
    expect([r.supplyId, r.saleId, r.saleItemId, r.quantity], where).toEqual([original!.supplyId, original!.saleId, original!.saleItemId, original!.quantity]);
    expect(r.id, where).toBeGreaterThan(original!.id);
    expect(saleStatus.get(r.saleId!), where).toBe("VOIDED");
    expect(reversed.has(original!.id), where).toBe(false);
    reversed.add(original!.id);
  }
  for (const out of movements.filter((m) => m.type === "SALE_OUT")) {
    expect(reversed.has(out.id), `SALE_OUT ${out.id} of a ${saleStatus.get(out.saleId!)} sale`).toBe(saleStatus.get(out.saleId!) === "VOIDED");
  }
}

/** The SALE_OUT movements of a sale, in ledger order (for void tests). */
export async function saleOutsOf(db: DbExecutor, saleId: number) {
  return (await db.select().from(inventoryMovements).where(eq(inventoryMovements.saleId, saleId)).orderBy(asc(inventoryMovements.id))).filter((m) => m.type === "SALE_OUT");
}
