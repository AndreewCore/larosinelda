import type { CatalogRepository, Product } from "@/modules/catalog/application/ports";
import type {
  CreateSupplyInput,
  RecipeInput,
  StockEntryInput,
  UpdateSupplyInput,
} from "@/modules/inventory/application/inventory.dto";
import type { InventoryLedger, InventoryRepository, LowStockSupply, Movement, RecipeItem, Supply } from "@/modules/inventory/application/ports";
import { RESTOCK_WINDOW_DAYS, suggestRestock } from "@/modules/inventory/domain/restock";
import { changedSupplyFields, lowStockAlerts } from "@/modules/inventory/domain/supply";
import { shopDayOf, shopDayWindow } from "@/shared/domain/shop-calendar";
import type { DbExecutor, Tx } from "@/shared/db/client";
import type { UnitOfWork } from "@/shared/db/uow";
import { ConflictError, NotFoundError, UnprocessableError } from "@/shared/errors";

const DAY_MS = 24 * 60 * 60 * 1000;

export type InventoryServiceDeps = {
  db: DbExecutor;
  uow: UnitOfWork;
  repository: (executor: DbExecutor) => InventoryRepository;
  ledger: (tx: Tx) => InventoryLedger;
  /** Recipes belong to products: their existence and version live in the catalogue. */
  catalog: (executor: DbExecutor) => CatalogRepository;
};

/** Repositories bound to one write transaction. */
type WriteScope = { repo: InventoryRepository; ledger: InventoryLedger; catalog: CatalogRepository };

/** A product's recipe with the version the editor must send back. */
export type ProductRecipe = { product: Pick<Product, "id" | "name" | "version" | "categoryName">; items: RecipeItem[] };

/**
 * Inventory use cases (M5). Each write is one unit of work whose checks
 * (existence, duplicates, versions, ledger position) are read in that same
 * transaction; stock only changes through the InventoryLedger.
 */
export class InventoryService {
  constructor(private readonly deps: InventoryServiceDeps) {}

  private get reader(): InventoryRepository {
    return this.deps.repository(this.deps.db);
  }

  /** Runs `fn` in a write transaction with everything bound to it. */
  private write<T>(fn: (scope: WriteScope) => Promise<T>): Promise<T> {
    return this.deps.uow.write((tx: Tx) =>
      fn({ repo: this.deps.repository(tx), ledger: this.deps.ledger(tx), catalog: this.deps.catalog(tx) }),
    );
  }

  /** Every supply, active or not, read fresh (no cache, like the catalogue). */
  listSupplies(): Promise<Supply[]> {
    return this.reader.listSupplies();
  }

  /** Active supplies at or below their minimum, most urgent first, each with its suggested restock (D-046). */
  async lowStock(): Promise<LowStockSupply[]> {
    const reader = this.reader;
    const [supplies, now] = await Promise.all([reader.listSupplies(), reader.now()]);
    const low = lowStockAlerts(supplies);
    if (low.length === 0) return [];
    // The last 7 Ecuador shop days, today included, like the panel's «7 días».
    const { toMs } = shopDayWindow(shopDayOf(now));
    const consumption = await reader.saleConsumption(toMs - RESTOCK_WINDOW_DAYS * DAY_MS, toMs);
    return low.map((s) => ({ ...s, restock: suggestRestock(s, consumption.get(s.id) ?? 0) }));
  }

  /** One supply; NotFoundError if it does not exist. */
  async getSupply(id: number): Promise<Supply> {
    const supply = await this.reader.findSupply(id);
    if (!supply) throw supplyNotFound();
    return supply;
  }

  /** History of a supply, latest first. */
  async listMovements(supplyId: number, limit: number): Promise<Movement[]> {
    await this.getSupply(supplyId);
    return this.reader.listMovements(supplyId, limit);
  }

  /** Creates a supply; an opening stock is recorded as its INITIAL movement in the same transaction. */
  async createSupply(input: CreateSupplyInput, userId: number): Promise<Supply> {
    return this.write(async ({ repo, ledger }) => {
      if (await repo.findSupplyClash(input.name)) throw supplyTaken();
      const id = await repo.insertSupply({ name: input.name, unit: input.unit, minStock: input.minStock, active: input.active ?? true });
      if (input.initialQty) {
        await ledger.receive({ supplyId: id, quantity: input.initialQty, type: "INITIAL", reason: "Stock inicial", userId });
      }
      return (await repo.findSupply(id))!;
    });
  }

  /**
   * Renames, changes the minimum or (de)activates a supply (no physical delete:
   * movements and recipes reference it). 409 SUPPLY_CHANGED past `expectedVersion`.
   */
  async updateSupply(id: number, input: UpdateSupplyInput): Promise<Supply> {
    const { expectedVersion, ...patch } = input;
    return this.write(async ({ repo }) => {
      const current = await repo.findSupply(id);
      if (!current) throw supplyNotFound();
      if (current.version !== expectedVersion) throw supplyChanged();
      const changes = changedSupplyFields(current, patch);
      if (Object.keys(changes).length === 0) return current;
      if (changes.name !== undefined && (await repo.findSupplyClash(changes.name, id))) throw supplyTaken();
      if ((await repo.updateSupply(id, expectedVersion, changes)) !== 1) throw supplyChanged();
      return (await repo.findSupply(id))!;
    });
  }

  /**
   * Records a delivery (IN movement with its reason). `expectedSeq` is the
   * ledger position the form saw: anything recorded since (another entry, a
   * sale) makes it 409 STOCK_CHANGED, so a double submit never adds twice.
   */
  async receiveStock(id: number, input: StockEntryInput, userId: number): Promise<{ supply: Supply; movement: Movement }> {
    return this.write(async ({ repo, ledger }) => {
      const current = await repo.findSupply(id);
      if (!current) throw supplyNotFound();
      if (!current.active) throw new UnprocessableError("SUPPLY_INACTIVE", "El insumo está desactivado. Actívalo antes de registrar un ingreso.");
      if (current.lastMovementSeq !== input.expectedSeq) throw stockChanged();
      const movement = await ledger.receive({
        supplyId: id,
        quantity: input.quantity,
        type: "IN",
        reason: input.reason,
        userId,
        expectedSeq: input.expectedSeq,
      });
      if (!movement) throw stockChanged();
      return { supply: (await repo.findSupply(id))!, movement };
    });
  }

  /** A product's recipe; NotFoundError if the product does not exist. */
  async getRecipe(productId: number): Promise<ProductRecipe> {
    const product = await this.deps.catalog(this.deps.db).findProduct(productId);
    if (!product) throw productNotFound();
    return { product: pickProduct(product), items: await this.reader.getRecipe(productId) };
  }

  /**
   * Replaces a product's recipe and bumps the product version (a checkout
   * quoted with the old recipe must notice, D-011). Every supply must exist and
   * be active. An identical recipe writes nothing.
   */
  async replaceRecipe(productId: number, input: RecipeInput): Promise<ProductRecipe> {
    return this.write(async ({ repo, catalog }) => {
      const product = await catalog.findProduct(productId);
      if (!product) throw productNotFound();
      if (product.version !== input.expectedVersion) throw productChanged();

      const supplies = new Map((await repo.findSupplies(input.items.map((i) => i.supplyId))).map((s) => [s.id, s]));
      const missing = input.items.find((i) => !supplies.has(i.supplyId));
      if (missing) throw new UnprocessableError("SUPPLY_NOT_FOUND", "Uno de los insumos elegidos no existe.");
      const inactive = input.items.find((i) => !supplies.get(i.supplyId)!.active);
      if (inactive) {
        throw new UnprocessableError("SUPPLY_INACTIVE", `El insumo «${supplies.get(inactive.supplyId)!.name}» está desactivado; quítalo de la receta o actívalo.`);
      }

      const current = await repo.getRecipe(productId);
      if (sameRecipe(current, input.items)) return { product: pickProduct(product), items: current };

      await repo.replaceRecipe(productId, input.items);
      if ((await catalog.updateProduct(productId, input.expectedVersion, {}, true)) !== 1) throw productChanged();
      return { product: pickProduct((await catalog.findProduct(productId))!), items: await repo.getRecipe(productId) };
    });
  }
}

/** Same supplies with the same quantities, regardless of order. */
function sameRecipe(current: readonly { supplyId: number; quantity: number }[], next: readonly { supplyId: number; quantity: number }[]): boolean {
  if (current.length !== next.length) return false;
  const byId = new Map(current.map((l) => [l.supplyId, l.quantity]));
  return next.every((l) => byId.get(l.supplyId) === l.quantity);
}

/** The product fields the recipe editor needs. */
function pickProduct(p: Product): ProductRecipe["product"] {
  return { id: p.id, name: p.name, version: p.version, categoryName: p.categoryName };
}

const supplyNotFound = () => new NotFoundError("El insumo no existe.");
const productNotFound = () => new NotFoundError("El producto no existe.");
const supplyTaken = () => new ConflictError("SUPPLY_NAME_TAKEN", "Ya existe un insumo con ese nombre.");
const supplyChanged = () =>
  new ConflictError("SUPPLY_CHANGED", "Otra persona modificó este insumo. Recarga la página y vuelve a intentarlo.");
const stockChanged = () =>
  new ConflictError("STOCK_CHANGED", "El stock cambió desde que abriste la página (otro ingreso o una venta). Recarga y revisa antes de registrar.");
const productChanged = () =>
  new ConflictError("PRODUCT_CHANGED", "Otra persona modificó este producto. Recarga la página y vuelve a intentarlo.");
