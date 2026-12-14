import { and, eq, sql } from "drizzle-orm";
import { sales } from "@/db/schema";
import { DB_NOW_MS } from "@/db/schema/_columns";
import type { KitchenOrder, KitchenRepository } from "@/modules/kitchen/application/kitchen-service";
import type { KitchenStatus } from "@/modules/kitchen/domain/kitchen";
import type { DbExecutor } from "@/shared/db/client";

/** Kitchen reads and the conditional status update, through Drizzle (D-047). */
export class DrizzleKitchenRepository implements KitchenRepository {
  constructor(private readonly db: DbExecutor) {}

  async now(): Promise<number> {
    const [row] = await this.db.all<{ now: number }>(sql`SELECT ${DB_NOW_MS} AS now`);
    return row.now;
  }

  async orders(fromMs: number, toMs: number, deliveredLimit: number): Promise<KitchenOrder[]> {
    // Open orders oldest first (the queue); delivered ones newest first and capped. sales_status_created_idx serves the window.
    const rows = await this.db.all<{ saleId: number; status: KitchenStatus; createdAt: number; invoiceNumber: string | null; name: string; quantity: number }>(sql`
      WITH picked AS (
        SELECT id, kitchen_status, created_at FROM sales
        WHERE status = 'COMPLETED' AND created_at >= ${fromMs} AND created_at < ${toMs} AND kitchen_status IN ('PREPARING', 'READY')
        UNION ALL
        SELECT * FROM (
          SELECT id, kitchen_status, created_at FROM sales
          WHERE status = 'COMPLETED' AND created_at >= ${fromMs} AND created_at < ${toMs} AND kitchen_status = 'DELIVERED'
          ORDER BY created_at DESC, id DESC
          LIMIT ${deliveredLimit}
        )
      )
      SELECT p.id AS saleId, p.kitchen_status AS status, p.created_at AS createdAt, i.number AS invoiceNumber,
             si.product_name AS name, si.quantity AS quantity
      FROM picked p
      LEFT JOIN invoices i ON i.sale_id = p.id
      JOIN sale_items si ON si.sale_id = p.id
      ORDER BY p.created_at, p.id, si.id`);
    const orders = new Map<number, KitchenOrder>();
    for (const r of rows) {
      const id = Number(r.saleId);
      const order = orders.get(id) ?? { saleId: id, invoiceNumber: r.invoiceNumber, status: r.status, createdAt: Number(r.createdAt), items: [] };
      order.items.push({ name: r.name, quantity: Number(r.quantity) });
      orders.set(id, order);
    }
    return [...orders.values()];
  }

  async status(saleId: number): Promise<KitchenStatus | null> {
    const [row] = await this.db
      .select({ status: sales.kitchenStatus })
      .from(sales)
      .where(and(eq(sales.id, saleId), eq(sales.status, "COMPLETED")))
      .limit(1);
    return row?.status ?? null;
  }

  async advance(saleId: number, from: KitchenStatus, to: KitchenStatus): Promise<number> {
    const result = await this.db
      .update(sales)
      .set({ kitchenStatus: to })
      .where(and(eq(sales.id, saleId), eq(sales.status, "COMPLETED"), eq(sales.kitchenStatus, from)))
      .run();
    return result.rowsAffected;
  }
}
