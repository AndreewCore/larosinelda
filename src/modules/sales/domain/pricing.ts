/**
 * PricingService (M2, ARCHITECTURE §2): order totals to the cent. Pure, all
 * arithmetic in integer cents through Money (R4). The discount applies to the
 * whole order (ARCHITECTURE §7) and is spread over the lines so that every
 * sale_items row satisfies its CHECKs and the lines add up to the sale.
 * IVA is charged on the discounted subtotal and rounded half-up once.
 */
import { Money } from "@/shared/money";

/** Order discount, normalised (ARCHITECTURE §7): none, a percentage in basis points, or an amount in cents. */
export type Discount = { type: "NONE" } | { type: "PERCENT"; bp: number } | { type: "AMOUNT"; cents: number };

export type PricedLineInput = { productId: number; unitPriceCents: number; quantity: number };
export type PricedLine = PricedLineInput & { lineSubtotalCents: number; lineDiscountCents: number; lineTotalCents: number };

export type Quote = {
  lines: PricedLine[];
  subtotalCents: number;
  discountCents: number;
  /** subtotal − discount: the base IVA is charged on. */
  taxableCents: number;
  ivaRateBp: number;
  ivaCents: number;
  totalCents: number;
};

export class DiscountTooLargeError extends Error {
  constructor(readonly discountCents: number, readonly subtotalCents: number) {
    super(`Discount ${discountCents} exceeds the subtotal ${subtotalCents}`);
    this.name = "DiscountTooLargeError";
  }
}

/** Discount in cents for a subtotal: percentages round half-up; an amount above the subtotal is refused. */
export function discountCents(subtotal: Money, discount: Discount): Money {
  switch (discount.type) {
    case "NONE":
      return Money.ZERO;
    case "PERCENT":
      return subtotal.percent(discount.bp);
    case "AMOUNT": {
      const amount = Money.fromCents(discount.cents);
      if (amount.compare(subtotal) > 0) throw new DiscountTooLargeError(discount.cents, subtotal.cents);
      return amount;
    }
  }
}

/**
 * Splits `total` cents over `weights` proportionally (largest remainder):
 * shares are integers, add up exactly to `total`, and ties go to the earlier
 * line, so the split is deterministic.
 */
export function allocate(total: number, weights: readonly number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum === 0) return weights.map(() => 0);
  const exact = weights.map((w) => (BigInt(total) * BigInt(w)));
  const shares = exact.map((e) => Number(e / BigInt(sum)));
  let left = total - shares.reduce((a, b) => a + b, 0);
  const order = exact
    .map((e, i) => ({ i, rem: Number(e % BigInt(sum)) }))
    .sort((a, b) => b.rem - a.rem || a.i - b.i);
  for (const { i } of order) {
    if (left === 0) break;
    shares[i]++;
    left--;
  }
  return shares;
}

/** The full quote of an order: lines, subtotal, discount, IVA and total, all in integer cents. */
export function quoteOrder(lines: readonly PricedLineInput[], discount: Discount, ivaRateBp: number): Quote {
  const subtotals = lines.map((l) => Money.fromCents(l.unitPriceCents).times(l.quantity));
  const subtotal = Money.sum(subtotals);
  const disc = discountCents(subtotal, discount);
  const shares = allocate(disc.cents, subtotals.map((s) => s.cents));
  const priced = lines.map((l, i) => ({
    ...l,
    lineSubtotalCents: subtotals[i].cents,
    lineDiscountCents: shares[i],
    lineTotalCents: subtotals[i].cents - shares[i],
  }));
  const taxable = subtotal.minus(disc);
  const iva = taxable.percent(ivaRateBp);
  return {
    lines: priced,
    subtotalCents: subtotal.cents,
    discountCents: disc.cents,
    taxableCents: taxable.cents,
    ivaRateBp,
    ivaCents: iva.cents,
    totalCents: taxable.plus(iva).cents,
  };
}
