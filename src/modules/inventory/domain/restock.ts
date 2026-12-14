/**
 * Suggested restock (D-046). Pure and deterministic: no framework, ORM or clock.
 */
import { formatQuantity, type SupplyUnit } from "@/modules/inventory/domain/supply";

/** Days of sales the consumption is averaged over, and days of stock the target covers. */
export const RESTOCK_WINDOW_DAYS = 7;
export const RESTOCK_COVERAGE_DAYS = 7;

/** Rounding step per unit: nobody orders 37 g of a supply, but they do count single cones. */
export const RESTOCK_STEP: Record<SupplyUnit, number> = { g: 100, ml: 100, unit: 1 };

export type RestockSuggestion = {
  /** Quantity to add, in the supply's base unit; 0 when the stock already reaches the target. */
  quantity: number;
  target: number;
  /** Net sale consumption of the window (sales minus voided sales), in base units. */
  consumed: number;
  /** One short sentence for the panel: how much and why. */
  reason: string;
};

/**
 * Target = max(2 × minimum, average daily consumption × coverage days); the
 * suggestion is what is missing to reach it, rounded up to the unit's step and
 * never negative. Twice the minimum is the floor so a slow week still leaves a
 * margin over the alert threshold instead of re-alerting after the next sale.
 */
export function suggestRestock(supply: { stockQty: number; minStock: number; unit: SupplyUnit }, consumedInWindow: number): RestockSuggestion {
  const consumed = Math.max(0, consumedInWindow);
  const daily = consumed / RESTOCK_WINDOW_DAYS;
  const target = Math.max(supply.minStock * 2, Math.ceil(daily * RESTOCK_COVERAGE_DAYS));
  const step = RESTOCK_STEP[supply.unit];
  const quantity = Math.max(0, Math.ceil((target - supply.stockQty) / step) * step);
  const q = (n: number) => formatQuantity(n, supply.unit);
  const why =
    consumed === 0
      ? `sin ventas en ${RESTOCK_WINDOW_DAYS} días, el objetivo es el doble del mínimo (${q(target)})`
      : `el consumo de ${RESTOCK_WINDOW_DAYS} días es de ${q(consumed)} y el mínimo es ${q(supply.minStock)}`;
  const reason = quantity === 0 ? `No hace falta reponer: ${why}.` : `Reponer ${q(quantity)}: ${why}.`;
  return { quantity, target, consumed, reason };
}
