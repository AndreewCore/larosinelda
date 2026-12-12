/**
 * Panel figures (M6): pure rules for the shape of the day's metrics. No Next,
 * Drizzle or Zod. The shop calendar lives in shared/domain/shop-calendar.
 */

/** Products listed in each «más vendidos» ranking. */
export const TOP_PRODUCTS_LIMIT = 5;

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
