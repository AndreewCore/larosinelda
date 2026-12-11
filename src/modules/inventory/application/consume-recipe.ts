import type { InventoryLedger, InventoryRepository, Movement, SaleLink } from "@/modules/inventory/application/ports";
import { planRecipeConsumption, type Shortage } from "@/modules/inventory/domain/stock";
import { ConflictError } from "@/shared/errors";

/** Without stock there is no sale (M5). Carries every shortage so the POS can name them. */
export class InsufficientStockError extends ConflictError {
  constructor(readonly shortages: readonly Shortage[]) {
    super("INSUFFICIENT_STOCK", "No hay stock suficiente de uno o más insumos.");
  }
}

/**
 * Takes the stock that selling `quantity` units of `productId` consumes,
 * following its current recipe: one SALE_OUT per supply. Must run inside the
 * caller's unit of work (repository and ledger bound to the same transaction),
 * so a shortage found halfway rolls back the earlier decrements too.
 *
 * Phase 3 ships it tested on its own; phase 4 calls it from checkout for each
 * sale item. A product without a recipe consumes nothing.
 */
export async function consumeRecipe(
  repo: InventoryRepository,
  ledger: InventoryLedger,
  input: { productId: number; quantity: number; userId: number | null } & SaleLink,
): Promise<Movement[]> {
  const recipe = await repo.getRecipe(input.productId);
  if (recipe.length === 0) return [];
  const supplies = await repo.findSupplies(recipe.map((line) => line.supplyId));
  const stock = new Map(supplies.map((s) => [s.id, s.stockQty]));
  const plan = planRecipeConsumption(recipe, input.quantity, stock);
  if (!plan.ok) throw new InsufficientStockError(plan.error);

  const movements: Movement[] = [];
  for (const c of plan.value) {
    const movement = await ledger.consume({ supplyId: c.supplyId, quantity: c.quantity, saleId: input.saleId, saleItemId: input.saleItemId, userId: input.userId });
    // The read above can be stale on a remote connection; the SQL guard is the authority.
    if (!movement) {
      const now = (await repo.findSupply(c.supplyId))?.stockQty ?? 0;
      throw new InsufficientStockError([{ supplyId: c.supplyId, required: c.quantity, available: now }]);
    }
    movements.push(movement);
  }
  return movements;
}
