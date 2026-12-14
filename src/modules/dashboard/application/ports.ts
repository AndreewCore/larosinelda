import type { HourBucket } from "@/modules/dashboard/domain/charts";
import type { MethodTotal, TopProduct } from "@/modules/dashboard/domain/metrics";

export type DayWindow = { fromMs: number; toMs: number };

/** A checkout operation left PROCESSING after its lease expired (T8), as the panel lists it. */
export type StaleOperation = {
  id: number;
  generation: number;
  cashierName: string;
  createdAt: number;
  leaseExpiresAtMs: number;
  /** Last attempt recorded for the operation, if the request got that far. */
  lastAttempt: { method: MethodTotal["method"]; amountCents: number; status: string } | null;
};

/**
 * Read-only aggregates for the panel. Every figure is computed by SQL over
 * COMPLETED sales only; nothing brings sale rows into JS.
 */
export interface DashboardRepository {
  /** The database clock, in ms: the panel's "today" follows the same clock as the sales. */
  now(): Promise<number>;
  /** COMPLETED sales of the window (count and total) and how many sales of the window were voided. */
  salesSummary(window: DayWindow): Promise<{ salesCount: number; totalCents: number; voidedCount: number }>;
  /** COMPLETED sales joined to their single APPROVED attempt, grouped by method. */
  methodTotals(window: DayWindow): Promise<MethodTotal[]>;
  /** Top products from the sale_items snapshots of COMPLETED sales, ties broken deterministically. */
  topProducts(window: DayWindow, by: "units" | "revenue", limit: number): Promise<TopProduct[]>;
  /** COMPLETED sales of the window grouped by the shop's local hour (0–23) of `created_at` (D-045). */
  hourlySales(window: DayWindow): Promise<HourBucket[]>;
  /** PROCESSING operations whose lease is already over by the database clock. */
  staleOperations(limit: number): Promise<StaleOperation[]>;
}
