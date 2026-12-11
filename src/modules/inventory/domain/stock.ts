/**
 * Recipe explosion and stock checks (StockService, ARCHITECTURE §2). Pure:
 * the ledger applies the plan inside a transaction, re-checking each
 * decrement in SQL (`stock_qty >= ?`), so this is the readable rule and the
 * SQL guard is the race-proof one.
 */
import { err, ok, type Result } from "@/shared/result";

/** One line of a recipe: how much of a supply one unit of the product consumes. */
export type RecipeLine = { supplyId: number; quantity: number };

/** What a sold quantity of a product takes from one supply. */
export type Consumption = { supplyId: number; quantity: number };

/** A supply that cannot cover what is asked of it. */
export type Shortage = { supplyId: number; required: number; available: number };

export class InvalidQuantityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidQuantityError";
  }
}

/** Throws unless `value` is a positive safe integer: base units are never fractional (DATA_MODEL). */
function assertPositiveInteger(value: number, what: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new InvalidQuantityError(`${what} must be a positive integer, got ${value}`);
  }
}

/**
 * Supplies consumed by selling `quantity` units of a product with `recipe`,
 * one entry per supply (repeated supplies are added up), in supply id order
 * so concurrent writers always touch rows in the same order.
 */
export function explodeRecipe(recipe: readonly RecipeLine[], quantity: number): Consumption[] {
  assertPositiveInteger(quantity, "Sold quantity");
  const totals = new Map<number, number>();
  for (const line of recipe) {
    assertPositiveInteger(line.quantity, "Recipe quantity");
    totals.set(line.supplyId, (totals.get(line.supplyId) ?? 0) + line.quantity * quantity);
  }
  const consumptions = [...totals].map(([supplyId, total]) => ({ supplyId, quantity: total }));
  for (const c of consumptions) assertPositiveInteger(c.quantity, "Consumed quantity");
  return consumptions.sort((a, b) => a.supplyId - b.supplyId);
}

/** Every supply whose stock (missing = 0) is below what `consumptions` need. */
export function findShortages(consumptions: readonly Consumption[], stock: ReadonlyMap<number, number>): Shortage[] {
  return consumptions
    .map((c) => ({ supplyId: c.supplyId, required: c.quantity, available: stock.get(c.supplyId) ?? 0 }))
    .filter((s) => s.available < s.required);
}

/**
 * The consumption plan for selling `quantity` units of a recipe, or every
 * shortage if the stock cannot cover it: without stock there is no sale (M5),
 * and nothing partial is ever planned.
 */
export function planRecipeConsumption(
  recipe: readonly RecipeLine[],
  quantity: number,
  stock: ReadonlyMap<number, number>,
): Result<Consumption[], Shortage[]> {
  const consumptions = explodeRecipe(recipe, quantity);
  const shortages = findShortages(consumptions, stock);
  return shortages.length > 0 ? err(shortages) : ok(consumptions);
}
