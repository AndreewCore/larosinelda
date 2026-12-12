/**
 * Panel figures (M6): pure rules for the shop calendar and the shape of the
 * day's metrics. No Next, Drizzle or Zod.
 */
import { shopDayRangeMs } from "@/modules/billing/domain/invoice";

/** Products listed in each «más vendidos» ranking. */
export const TOP_PRODUCTS_LIMIT = 5;

/** Ecuador is UTC−5 all year (no daylight saving), as in the invoice filters (D-029). */
const SHOP_UTC_OFFSET_MS = -5 * 60 * 60 * 1000;

/** The shop's calendar day (`yyyy-mm-dd`, Ecuador) that contains the instant `ms`. */
export function shopDayOf(ms: number): string {
  return new Date(ms + SHOP_UTC_OFFSET_MS).toISOString().slice(0, 10);
}

/** Half-open [fromMs, toMs) window of one shop day. */
export function shopDayWindow(day: string): { fromMs: number; toMs: number } {
  const { fromMs, toMs } = shopDayRangeMs(day, day);
  return { fromMs: fromMs!, toMs: toMs! };
}

export type PaymentMethodKey = "CASH" | "TEST_CARD" | "TRANSFER";
export const PAYMENT_METHOD_ORDER: readonly PaymentMethodKey[] = ["CASH", "TEST_CARD", "TRANSFER"];

export type MethodTotal = { method: PaymentMethodKey; salesCount: number; totalCents: number };

/**
 * Every method in canonical order, zero where nothing was sold, so the panel
 * always shows the three rows and their sum equals the day's total.
 */
export function completeMethodTotals(rows: readonly MethodTotal[]): MethodTotal[] {
  const byMethod = new Map(rows.map((r) => [r.method, r]));
  return PAYMENT_METHOD_ORDER.map((method) => byMethod.get(method) ?? { method, salesCount: 0, totalCents: 0 });
}

export type TopProduct = { productId: number; name: string; categoryName: string; units: number; revenueCents: number };
