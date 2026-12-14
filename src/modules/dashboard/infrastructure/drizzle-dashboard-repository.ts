import { sql } from "drizzle-orm";
import { DB_NOW_MS } from "@/db/schema/_columns";
import type { DashboardRepository, DayWindow, StaleOperation } from "@/modules/dashboard/application/ports";
import type { HourBucket } from "@/modules/dashboard/domain/charts";
import type { MethodTotal, PaymentMethodKey, TopProduct } from "@/modules/dashboard/domain/metrics";
import { SHOP_UTC_OFFSET_MS } from "@/shared/domain/shop-calendar";
import type { DbExecutor } from "@/shared/db/client";

/**
 * Panel aggregates in SQL (M6). Every query filters `sales.status =
 * 'COMPLETED'` and the day window on `sales.created_at`, which the existing
 * `sales_status_created_idx (status, created_at)` serves; sale lines and
 * attempts are reached through their `sale_id` indexes. No new index needed.
 */
export class DrizzleDashboardRepository implements DashboardRepository {
  constructor(private readonly db: DbExecutor) {}

  async now(): Promise<number> {
    const [row] = await this.db.all<{ now: number }>(sql`SELECT ${DB_NOW_MS} AS now`);
    return row.now;
  }

  async salesSummary({ fromMs, toMs }: DayWindow) {
    const [row] = await this.db.all<{ salesCount: number; totalCents: number; voidedCount: number }>(sql`
      SELECT
        count(*) FILTER (WHERE status = 'COMPLETED') AS salesCount,
        coalesce(sum(total_cents) FILTER (WHERE status = 'COMPLETED'), 0) AS totalCents,
        count(*) FILTER (WHERE status = 'VOIDED') AS voidedCount
      FROM sales
      WHERE created_at >= ${fromMs} AND created_at < ${toMs}`);
    return { salesCount: Number(row.salesCount), totalCents: Number(row.totalCents), voidedCount: Number(row.voidedCount) };
  }

  async methodTotals({ fromMs, toMs }: DayWindow): Promise<MethodTotal[]> {
    // ARCHITECTURE §8: a COMPLETED sale joined to its single APPROVED attempt
    // (payment_attempts.sale_id is UNIQUE and only set on APPROVED). Rejected
    // and failed attempts carry no sale_id, so they cannot leak into the totals.
    const rows = await this.db.all<{ method: PaymentMethodKey; salesCount: number; totalCents: number }>(sql`
      SELECT pa.method AS method, count(*) AS salesCount, sum(s.total_cents) AS totalCents
      FROM sales s
      JOIN payment_attempts pa ON pa.sale_id = s.id AND pa.status = 'APPROVED'
      WHERE s.status = 'COMPLETED' AND s.created_at >= ${fromMs} AND s.created_at < ${toMs}
      GROUP BY pa.method`);
    return rows.map((r) => ({ method: r.method, salesCount: Number(r.salesCount), totalCents: Number(r.totalCents) }));
  }

  async topProducts({ fromMs, toMs }: DayWindow, by: "units" | "revenue", limit: number): Promise<TopProduct[]> {
    // Revenue is the line total after the order discount and before IVA, from the snapshots (T12).
    // product_id breaks the last tie so the ranking never depends on row order.
    const order = by === "units" ? sql`units DESC, revenueCents DESC, productId ASC` : sql`revenueCents DESC, units DESC, productId ASC`;
    const rows = await this.db.all<TopProduct>(sql`
      WITH ranked AS (
        SELECT si.product_id AS productId, sum(si.quantity) AS units, sum(si.line_total_cents) AS revenueCents, max(si.id) AS lastItemId
        FROM sale_items si
        JOIN sales s ON s.id = si.sale_id
        WHERE s.status = 'COMPLETED' AND s.created_at >= ${fromMs} AND s.created_at < ${toMs}
        GROUP BY si.product_id
        ORDER BY ${order}
        LIMIT ${limit}
      )
      -- The day's newest snapshot names the product, even if it was renamed during the day.
      SELECT r.productId AS productId, r.units AS units, r.revenueCents AS revenueCents, x.product_name AS name, x.category_name AS categoryName
      FROM ranked r
      JOIN sale_items x ON x.id = r.lastItemId
      ORDER BY ${order}`);
    return rows.map((r) => ({ ...r, productId: Number(r.productId), units: Number(r.units), revenueCents: Number(r.revenueCents) }));
  }

  async hourlySales({ fromMs, toMs }: DayWindow): Promise<HourBucket[]> {
    // Ecuador has a fixed offset (no DST), so the local hour is plain integer arithmetic on created_at.
    const rows = await this.db.all<HourBucket>(sql`
      SELECT ((created_at + ${SHOP_UTC_OFFSET_MS}) / 3600000) % 24 AS hour, count(*) AS salesCount, sum(total_cents) AS totalCents
      FROM sales
      WHERE status = 'COMPLETED' AND created_at >= ${fromMs} AND created_at < ${toMs}
      GROUP BY hour`);
    return rows.map((r) => ({ hour: Number(r.hour), salesCount: Number(r.salesCount), totalCents: Number(r.totalCents) }));
  }

  async staleOperations(limit: number): Promise<StaleOperation[]> {
    // Same condition as the takeover (ARCHITECTURE §6), on the database clock;
    // checkout_operations_state_lease_idx serves it.
    const rows = await this.db.all<{
      id: number;
      generation: number;
      cashierName: string;
      createdAt: number;
      leaseExpiresAtMs: number;
      method: PaymentMethodKey | null;
      amountCents: number | null;
      attemptStatus: string | null;
    }>(sql`
      SELECT o.id AS id, o.generation AS generation, u.name AS cashierName, o.created_at AS createdAt,
             o.lease_expires_at_ms AS leaseExpiresAtMs, pa.method AS method, pa.amount_cents AS amountCents, pa.status AS attemptStatus
      FROM checkout_operations o
      JOIN users u ON u.id = o.cashier_id
      LEFT JOIN payment_attempts pa ON pa.id = (SELECT max(id) FROM payment_attempts WHERE operation_id = o.id)
      WHERE o.state = 'PROCESSING' AND o.lease_expires_at_ms < ${DB_NOW_MS}
      ORDER BY o.id
      LIMIT ${limit}`);
    return rows.map((r) => ({
      id: r.id,
      generation: r.generation,
      cashierName: r.cashierName,
      createdAt: r.createdAt,
      leaseExpiresAtMs: r.leaseExpiresAtMs,
      lastAttempt: r.method === null ? null : { method: r.method, amountCents: Number(r.amountCents), status: r.attemptStatus! },
    }));
  }
}
