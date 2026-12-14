import { fileURLToPath } from "node:url";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { inventoryMovements, products, recipeItems, supplies, users } from "@/db/schema";
import { fileSeedAssets, runSeed, seedConfigFromEnv } from "@/db/seed";
import { ScryptPasswordHasher } from "@/modules/auth/infrastructure/scrypt-password-hasher";
import { DrizzleCatalogRepository } from "@/modules/catalog/infrastructure/drizzle-catalog-repository";
import { consumeRecipe, InsufficientStockError } from "@/modules/inventory/application/consume-recipe";
import { InventoryService } from "@/modules/inventory/application/inventory-service";
import type { Movement, RecipeItem, Supply } from "@/modules/inventory/application/ports";
import { DrizzleInventoryLedger } from "@/modules/inventory/infrastructure/drizzle-inventory-ledger";
import { DrizzleInventoryRepository } from "@/modules/inventory/infrastructure/drizzle-inventory-repository";
import { createContainer, type Container } from "@/shared/container";
import { FakeImageStorage } from "@/shared/images/adapters";
import { assertLedgerConsistent } from "./helpers/ledger";
import { createSale, insertRow, validRow, type Baseline } from "./helpers/rows";
import { createTestDatabase, type TestDatabase } from "./helpers/test-db";

// The real route.ts modules, with only the DAL's cookie read and the container
// replaced (as in catalog.test.ts). Guards, handleRoute, DTOs, use cases, the
// ledger and the database constraints are real.
const state = vi.hoisted(() => ({ app: null as Container | null, token: undefined as string | undefined }));
vi.mock("@/shared/container", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/container")>()),
  getContainer: () => state.app!,
}));
vi.mock("@/shared/auth/dal", async () => {
  const { createAuthGuard } = await import("@/shared/auth/guard");
  return createAuthGuard(async () => state.token, (token) => state.app!.auth.resolveSession(token));
});

const suppliesRoute = await import("@/app/api/inventory/supplies/route");
const supplyRoute = await import("@/app/api/inventory/supplies/[id]/route");
const entriesRoute = await import("@/app/api/inventory/supplies/[id]/entries/route");
const movementsRoute = await import("@/app/api/inventory/supplies/[id]/movements/route");
const lowStockRoute = await import("@/app/api/inventory/low-stock/route");
const recipeRoute = await import("@/app/api/inventory/recipes/[productId]/route");

const hasher = new ScryptPasswordHasher({ N: 2 ** 10, r: 8, p: 1, keyLength: 32, saltLength: 16 });
const config = seedConfigFromEnv({
  SEED_ADMIN_EMAIL: "admin@rosinelda.test",
  SEED_ADMIN_PASSWORD: "admin-demo-123",
  SEED_CASHIER_EMAIL: "cajero@rosinelda.test",
  SEED_CASHIER_PASSWORD: "cajero-demo-123",
});
const assets = fileSeedAssets(fileURLToPath(new URL("../../assets/images", import.meta.url)));

let t: TestDatabase;
let tokens: { admin: string; cashier: string };

beforeEach(async () => {
  t = await createTestDatabase();
  const images = new FakeImageStorage();
  state.app = createContainer(t, { hasher }, { images });
  await runSeed(t, config, hasher, { images, assets });
  const login = (email: string, password: string) => state.app!.auth.login({ email, password }).then((r) => r.token);
  tokens = { admin: await login(config.admin.email, config.admin.password), cashier: await login(config.cashier.email, config.cashier.password) };
});
afterEach(async () => {
  // Every test touches inventory: the ledger must reconcile after each (TEST_PLAN).
  await assertLedgerConsistent(t.db);
  state.token = undefined;
  t.close();
});

type Handler = (request: Request, context: never) => Promise<Response>;
type ApiBody = {
  error?: { code: string; message: string; issues?: { path: string }[] };
  supply?: Supply;
  supplies?: Supply[];
  movement?: Movement;
  movements?: Movement[];
  recipe?: { product: { id: number; version: number }; items: RecipeItem[] };
};

/** Calls a route handler as `as`, with an optional JSON body and route params. */
async function call(
  handler: Handler,
  { as = "admin", method = "GET", query = "", body, params = {} }: { as?: "admin" | "cashier" | "anon"; method?: string; query?: string; body?: unknown; params?: Record<string, number | string> } = {},
) {
  state.token = as === "anon" ? undefined : tokens[as];
  const init: RequestInit = { method };
  if (body !== undefined) {
    init.body = typeof body === "string" ? body : JSON.stringify(body);
    init.headers = { "content-type": "application/json" };
  }
  const context = { params: Promise.resolve(Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)]))) } as never;
  const res = await handler(new Request(`http://localhost/api/x${query}`, init), context);
  return { status: res.status, body: (await res.json()) as ApiBody };
}

const supplyByName = async (name: string) => (await t.db.select().from(supplies).where(eq(supplies.name, name)))[0];
const productByName = async (name: string) => (await t.db.select().from(products).where(eq(products.name, name)))[0];
const snapshot = async () => ({
  supplies: await t.db.select().from(supplies),
  movements: await t.db.select().from(inventoryMovements),
  recipes: await t.db.select().from(recipeItems),
  products: await t.db.select().from(products),
});

describe("authorisation matrix of the inventory routes (D-020)", () => {
  it.each([
    ["POST /inventory/supplies", suppliesRoute.POST, "POST", { name: "Nuevo insumo", unit: "g", minStock: 10 }, {}],
    ["PATCH /inventory/supplies/:id", supplyRoute.PATCH, "PATCH", { expectedVersion: 1, minStock: 5 }, { id: 1 }],
    ["POST /inventory/supplies/:id/entries", entriesRoute.POST, "POST", { expectedSeq: 1, quantity: 100, reason: "Compra" }, { id: 1 }],
    ["PUT /inventory/recipes/:productId", recipeRoute.PUT, "PUT", { expectedVersion: 1, items: [{ supplyId: 1, quantity: 50 }] }, { productId: 1 }],
  ] as const)("%s: 401 anonymous, 403 cashier (nothing written), 2xx admin", async (_name, handler, method, body, params) => {
    const before = await snapshot();
    expect((await call(handler, { as: "anon", method, body, params })).status).toBe(401);
    const denied = await call(handler, { as: "cashier", method, body, params });
    expect(denied).toEqual({ status: 403, body: { error: { code: "FORBIDDEN", message: expect.any(String) } } });
    expect(await snapshot()).toEqual(before);
    expect((await call(handler, { as: "admin", method, body, params })).status).toBeLessThan(300);
  });

  it.each([
    ["GET /inventory/supplies", suppliesRoute.GET, {}],
    ["GET /inventory/supplies/:id", supplyRoute.GET, { id: 1 }],
    ["GET /inventory/supplies/:id/movements", movementsRoute.GET, { id: 1 }],
    ["GET /inventory/low-stock", lowStockRoute.GET, {}],
    ["GET /inventory/recipes/:productId", recipeRoute.GET, { productId: 1 }],
  ] as const)("%s: 401 anonymous, 200 for cashier and admin (consulting is allowed)", async (_name, handler, params) => {
    expect((await call(handler, { as: "anon", params })).status).toBe(401);
    expect((await call(handler, { as: "cashier", params })).status).toBe(200);
    expect((await call(handler, { as: "admin", params })).status).toBe(200);
  });

  it("there is no DELETE anywhere and no route writes the stock directly", () => {
    for (const route of [suppliesRoute, supplyRoute, entriesRoute, movementsRoute, recipeRoute]) expect("DELETE" in route).toBe(false);
    expect("PUT" in supplyRoute || "PATCH" in entriesRoute).toBe(false);
  });
});

describe("supplies", () => {
  it("creates a supply with its opening stock as an INITIAL movement by the admin", async () => {
    const res = await call(suppliesRoute.POST, { method: "POST", body: { name: "  Manjar  de leche ", unit: "g", minStock: 200, initialQty: 1500 } });
    expect(res.status).toBe(201);
    expect(res.body.supply).toMatchObject({ name: "Manjar de leche", unit: "g", stockQty: 1500, minStock: 200, lastMovementSeq: 1, version: 1, active: true });
    const history = await call(movementsRoute.GET, { params: { id: res.body.supply!.id } });
    expect(history.body.movements).toMatchObject([{ type: "INITIAL", quantity: 1500, balanceAfter: 1500, userName: "Administración", reason: "Stock inicial" }]);
  });

  it("a supply without opening stock records no movement", async () => {
    const res = await call(suppliesRoute.POST, { method: "POST", body: { name: "Canela", unit: "g", minStock: 0 } });
    expect(res.body.supply).toMatchObject({ stockQty: 0, lastMovementSeq: 0 });
    expect((await call(movementsRoute.GET, { params: { id: res.body.supply!.id } })).body.movements).toEqual([]);
  });

  it("refuses a duplicate name regardless of case (409) and fractional quantities (422)", async () => {
    expect((await call(suppliesRoute.POST, { method: "POST", body: { name: "HIELO", unit: "g", minStock: 0 } })).body.error?.code).toBe("SUPPLY_NAME_TAKEN");
    const fractional = await call(suppliesRoute.POST, { method: "POST", body: { name: "Azúcar", unit: "g", minStock: 0, initialQty: 2.5 } });
    expect(fractional.status).toBe(422);
    expect(fractional.body.error?.issues?.map((i) => i.path)).toContain("initialQty");
  });

  it("edits name, minimum and state with the version; a stale version is 409 and writes nothing", async () => {
    const hielo = await supplyByName("Hielo");
    const ok = await call(supplyRoute.PATCH, { method: "PATCH", params: { id: hielo.id }, body: { expectedVersion: 1, minStock: 6000, name: "Hielo en cubos" } });
    expect(ok.body.supply).toMatchObject({ name: "Hielo en cubos", minStock: 6000, version: 2, stockQty: hielo.stockQty });
    const before = await snapshot();
    const stale = await call(supplyRoute.PATCH, { method: "PATCH", params: { id: hielo.id }, body: { expectedVersion: 1, minStock: 1 } });
    expect(stale).toMatchObject({ status: 409, body: { error: { code: "SUPPLY_CHANGED" } } });
    expect(await snapshot()).toEqual(before);
  });

  it("a PATCH that changes nothing does not bump the version", async () => {
    const leche = await supplyByName("Leche");
    const res = await call(supplyRoute.PATCH, { method: "PATCH", params: { id: leche.id }, body: { expectedVersion: 1, minStock: leche.minStock } });
    expect(res.body.supply?.version).toBe(1);
  });

  it("two concurrent edits on the same version: exactly one wins", async () => {
    const leche = await supplyByName("Leche");
    const results = await Promise.all(
      [100, 200].map((minStock) => call(supplyRoute.PATCH, { method: "PATCH", params: { id: leche.id }, body: { expectedVersion: 1, minStock } })),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await supplyByName("Leche")).version).toBe(2);
  });

  it("an unknown or malformed id is 404", async () => {
    expect((await call(supplyRoute.GET, { params: { id: 99_999 } })).status).toBe(404);
    expect((await call(supplyRoute.GET, { params: { id: "abc" } })).status).toBe(404);
    expect((await call(movementsRoute.GET, { params: { id: 99_999 } })).status).toBe(404);
  });
});

describe("stock entries and history (append-only ledger)", () => {
  it("an entry adds stock, records IN with reason and user, and shows first in the history", async () => {
    const hielo = await supplyByName("Hielo");
    const res = await call(entriesRoute.POST, { method: "POST", params: { id: hielo.id }, body: { expectedSeq: 1, quantity: 2500, reason: "Compra semanal" } });
    expect(res.status).toBe(201);
    expect(res.body.supply).toMatchObject({ stockQty: hielo.stockQty + 2500, lastMovementSeq: 2 });
    expect(res.body.movement).toMatchObject({ type: "IN", direction: 1, quantity: 2500, balanceAfter: hielo.stockQty + 2500, supplySeq: 2, reason: "Compra semanal", userName: "Administración" });
    const history = (await call(movementsRoute.GET, { params: { id: hielo.id } })).body.movements!;
    expect(history.map((m) => [m.supplySeq, m.type])).toEqual([[2, "IN"], [1, "INITIAL"]]);
    expect((await call(movementsRoute.GET, { params: { id: hielo.id }, query: "?limit=1" })).body.movements).toHaveLength(1);
  });

  it("a stale ledger position (double submit) is 409 STOCK_CHANGED and adds nothing", async () => {
    const hielo = await supplyByName("Hielo");
    const body = { expectedSeq: 1, quantity: 100, reason: "Compra" };
    expect((await call(entriesRoute.POST, { method: "POST", params: { id: hielo.id }, body })).status).toBe(201);
    const before = await snapshot();
    expect(await call(entriesRoute.POST, { method: "POST", params: { id: hielo.id }, body })).toMatchObject({ status: 409, body: { error: { code: "STOCK_CHANGED" } } });
    expect(await snapshot()).toEqual(before);
  });

  it("two concurrent entries with the same position: one is recorded, the other 409", async () => {
    const leche = await supplyByName("Leche");
    const results = await Promise.all(
      [1, 2].map((n) => call(entriesRoute.POST, { method: "POST", params: { id: leche.id }, body: { expectedSeq: 1, quantity: 100 * n, reason: `Compra ${n}` } })),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect((await supplyByName("Leche")).lastMovementSeq).toBe(2);
  });

  it("refuses zero, negative, fractional or reason-less entries (422), an inactive supply (422) and an unknown one (404)", async () => {
    const hielo = await supplyByName("Hielo");
    const before = await snapshot();
    for (const body of [
      { expectedSeq: 1, quantity: 0, reason: "Compra" },
      { expectedSeq: 1, quantity: -10, reason: "Compra" },
      { expectedSeq: 1, quantity: 1.5, reason: "Compra" },
      { expectedSeq: 1, quantity: 10, reason: "" },
    ]) {
      expect((await call(entriesRoute.POST, { method: "POST", params: { id: hielo.id }, body })).status, JSON.stringify(body)).toBe(422);
    }
    await call(supplyRoute.PATCH, { method: "PATCH", params: { id: hielo.id }, body: { expectedVersion: 1, active: false } });
    const inactive = await call(entriesRoute.POST, { method: "POST", params: { id: hielo.id }, body: { expectedSeq: 1, quantity: 10, reason: "Compra" } });
    expect(inactive).toMatchObject({ status: 422, body: { error: { code: "SUPPLY_INACTIVE" } } });
    expect((await call(entriesRoute.POST, { method: "POST", params: { id: 99_999 }, body: { expectedSeq: 0, quantity: 1, reason: "Compra" } })).status).toBe(404);
    expect((await snapshot()).movements).toEqual(before.movements);
  });

  it("movements cannot be updated or deleted, not even directly in the database (triggers)", async () => {
    await expect(t.client.execute("UPDATE inventory_movements SET quantity = 1")).rejects.toThrow(/append-only/);
    await expect(t.client.execute("DELETE FROM inventory_movements")).rejects.toThrow(/not allowed/);
  });

  it("rollback: a failure after the stock UPDATE leaves neither stock nor movement", async () => {
    const failing = new InventoryService({
      db: t.db,
      uow: state.app!.uow,
      repository: (e) => new DrizzleInventoryRepository(e),
      catalog: (e) => new DrizzleCatalogRepository(e),
      ledger: (tx) => {
        const real = new DrizzleInventoryLedger(tx);
        return {
          consume: (input) => real.consume(input),
          reverse: (input) => real.reverse(input),
          receive: async (input) => {
            await real.receive(input);
            throw new Error("injected failure after the ledger wrote");
          },
        };
      },
    });
    const hielo = await supplyByName("Hielo");
    const before = await snapshot();
    await expect(failing.receiveStock(hielo.id, { expectedSeq: 1, quantity: 10, reason: "Compra" }, 1)).rejects.toThrow("injected failure");
    await expect(failing.createSupply({ name: "Nuevo", unit: "g", minStock: 0, initialQty: 10 }, 1)).rejects.toThrow("injected failure");
    expect(await snapshot()).toEqual(before);
  });
});

describe("low-stock alert", () => {
  const lowNames = async () => (await call(lowStockRoute.GET)).body.supplies!.map((s) => s.name);

  it("lists the seeded low supply; raising a minimum adds one, an entry above it removes it", async () => {
    expect(await lowNames()).toEqual(["Canasta de waffle"]);
    const banano = await supplyByName("Banano");
    await call(supplyRoute.PATCH, { method: "PATCH", params: { id: banano.id }, body: { expectedVersion: 1, minStock: banano.stockQty } });
    expect(await lowNames()).toEqual(["Canasta de waffle", "Banano"]);
    await call(entriesRoute.POST, { method: "POST", params: { id: banano.id }, body: { expectedSeq: 1, quantity: 1, reason: "Compra" } });
    expect(await lowNames()).toEqual(["Canasta de waffle"]);
  });

  it("a deactivated supply stops alerting", async () => {
    const canasta = await supplyByName("Canasta de waffle");
    await call(supplyRoute.PATCH, { method: "PATCH", params: { id: canasta.id }, body: { expectedVersion: 1, active: false } });
    expect(await lowNames()).toEqual([]);
  });
});

describe("recipes", () => {
  it("replacing a recipe stores it and bumps the product version; the same recipe again writes nothing", async () => {
    const copa = await productByName("Copa Mix");
    const [leche, banano] = [await supplyByName("Leche"), await supplyByName("Banano")];
    const items = [{ supplyId: leche.id, quantity: 120 }, { supplyId: banano.id, quantity: 1 }];
    const res = await call(recipeRoute.PUT, { method: "PUT", params: { productId: copa.id }, body: { expectedVersion: copa.version, items } });
    expect(res.status).toBe(200);
    expect(res.body.recipe!.product.version).toBe(copa.version + 1);
    expect(res.body.recipe!.items.map((i) => [i.supplyName, i.quantity, i.unit])).toEqual([["Banano", 1, "unit"], ["Leche", 120, "ml"]]);
    const again = await call(recipeRoute.PUT, { method: "PUT", params: { productId: copa.id }, body: { expectedVersion: copa.version + 1, items: [...items].reverse() } });
    expect(again.body.recipe!.product.version).toBe(copa.version + 1);
    expect((await call(recipeRoute.GET, { as: "cashier", params: { productId: copa.id } })).body.recipe!.items).toHaveLength(2);
  });

  it("an empty recipe is allowed (the product consumes nothing)", async () => {
    const copa = await productByName("Copa Mix");
    const res = await call(recipeRoute.PUT, { method: "PUT", params: { productId: copa.id }, body: { expectedVersion: copa.version, items: [] } });
    expect(res.body.recipe!.items).toEqual([]);
  });

  it("a stale product version is 409 PRODUCT_CHANGED; unknown or inactive supplies are 422; nothing written", async () => {
    const copa = await productByName("Copa Mix");
    const hielo = await supplyByName("Hielo");
    await call(supplyRoute.PATCH, { method: "PATCH", params: { id: hielo.id }, body: { expectedVersion: 1, active: false } });
    const before = await snapshot();
    const put = (body: unknown) => call(recipeRoute.PUT, { method: "PUT", params: { productId: copa.id }, body });
    expect(await put({ expectedVersion: copa.version + 5, items: [] })).toMatchObject({ status: 409, body: { error: { code: "PRODUCT_CHANGED" } } });
    expect(await put({ expectedVersion: copa.version, items: [{ supplyId: 99_999, quantity: 1 }] })).toMatchObject({ status: 422, body: { error: { code: "SUPPLY_NOT_FOUND" } } });
    expect(await put({ expectedVersion: copa.version, items: [{ supplyId: hielo.id, quantity: 1 }] })).toMatchObject({ status: 422, body: { error: { code: "SUPPLY_INACTIVE" } } });
    expect((await put({ expectedVersion: copa.version, items: [{ supplyId: hielo.id, quantity: 0.5 }] })).status).toBe(422);
    expect((await call(recipeRoute.PUT, { method: "PUT", params: { productId: 99_999 }, body: { expectedVersion: 1, items: [] } })).status).toBe(404);
    expect(await snapshot()).toEqual(before);
  });

  it("a recipe change invalidates a catalogue edit made with the old version (same version counter)", async () => {
    const copa = await productByName("Copa Mix");
    await call(recipeRoute.PUT, { method: "PUT", params: { productId: copa.id }, body: { expectedVersion: copa.version, items: [] } });
    const product = await state.app!.catalog.updateProduct(copa.id, { expectedVersion: copa.version, priceCents: 1 }).catch((e: { code: string }) => e.code);
    expect(product).toBe("PRODUCT_CHANGED");
  });

  it("rollback: if bumping the product version fails, the recipe is not replaced", async () => {
    const failing = new InventoryService({
      db: t.db,
      uow: state.app!.uow,
      repository: (e) => new DrizzleInventoryRepository(e),
      ledger: (tx) => new DrizzleInventoryLedger(tx),
      catalog: (e) => {
        const real = new DrizzleCatalogRepository(e);
        return Object.assign(Object.create(real) as DrizzleCatalogRepository, {
          updateProduct: async () => {
            throw new Error("injected failure on version bump");
          },
        });
      },
    });
    const copa = await productByName("Copa Mix");
    const before = await snapshot();
    await expect(failing.replaceRecipe(copa.id, { expectedVersion: copa.version, items: [] })).rejects.toThrow("injected failure");
    expect(await snapshot()).toEqual(before);
  });
});

describe("recipe consumption (phase 4 will call it from checkout; tested here on its own)", () => {
  /** A sale with one item of `productName`, written with raw SQL (no checkout yet). */
  async function saleItemFor(productName: string, quantity: number) {
    const cashier = (await t.db.select().from(users).where(eq(users.role, "CASHIER")))[0].id;
    const product = (await productByName(productName)).id;
    const { sale } = await createSale(t.client, { cashier });
    const base = validRow.sale_items({ sale, product } as Baseline);
    const line = Number(base.unit_price_cents) * quantity;
    const saleItem = await insertRow(t.client, "sale_items", { ...base, quantity, line_subtotal_cents: line, line_total_cents: line });
    return { productId: product, saleId: sale, saleItemId: saleItem, quantity, userId: cashier };
  }

  const consume = (input: Awaited<ReturnType<typeof saleItemFor>>) =>
    state.app!.uow.write((tx) => consumeRecipe(new DrizzleInventoryRepository(tx), new DrizzleInventoryLedger(tx), input));

  it("takes each supply of the recipe × quantity with one SALE_OUT each, linked to the sale item", async () => {
    const item = await saleItemFor("Copa Amor", 2);
    const before = { copa: await supplyByName("Copa desechable"), chocolate: await supplyByName("Helado de chocolate") };
    const movements = await consume(item);
    expect(movements).toHaveLength(4);
    expect(movements.every((m) => m.type === "SALE_OUT" && m.direction === -1 && m.saleId === item.saleId)).toBe(true);
    expect((await supplyByName("Copa desechable")).stockQty).toBe(before.copa.stockQty - 2);
    expect((await supplyByName("Helado de chocolate")).stockQty).toBe(before.chocolate.stockQty - 320);
    const rows = await t.db.select().from(inventoryMovements).where(eq(inventoryMovements.type, "SALE_OUT"));
    expect(rows.every((r) => r.saleItemId === item.saleItemId)).toBe(true);
  });

  it("saleConsumption sums the SALE_OUT of a window in SQL: a movement on the inclusive start counts, one on the exclusive end does not (D-046)", async () => {
    // The ledger is append-only (a trigger refuses UPDATE), so the window is placed on the movements' real times.
    const inside = await consume(await saleItemFor("Copa Amor", 1));
    await new Promise((resolve) => setTimeout(resolve, 5)); // distinct created_at for the second sale
    const outside = await consume(await saleItemFor("Copa Amor", 2));
    const fromMs = inside[0].createdAt;
    const toMs = outside[0].createdAt;
    expect(toMs).toBeGreaterThan(fromMs);
    const chocolate = await supplyByName("Helado de chocolate");
    const repo = new DrizzleInventoryRepository(t.db);
    // Copa Amor takes 160 g of chocolate each: only the copa on the start edge counts; one ms later both do.
    expect((await repo.saleConsumption(fromMs, toMs)).get(chocolate.id)).toBe(160);
    expect((await repo.saleConsumption(fromMs, toMs + 1)).get(chocolate.id)).toBe(480);
    expect((await repo.saleConsumption(fromMs + 1, toMs + 1)).get(chocolate.id)).toBe(320);
  });

  it("without stock it refuses with every shortage and writes nothing", async () => {
    const item = await saleItemFor("Canasta de waffle", 13); // 12 baskets in stock
    const before = await snapshot();
    const error = await consume(item).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(InsufficientStockError);
    const canasta = await supplyByName("Canasta de waffle");
    expect((error as InsufficientStockError).shortages).toEqual([{ supplyId: canasta.id, required: 13, available: 12 }]);
    expect(await snapshot()).toEqual(before);
  });

  it("exactly the remaining stock is allowed and leaves 0", async () => {
    await consume(await saleItemFor("Canasta de waffle", 12));
    expect((await supplyByName("Canasta de waffle")).stockQty).toBe(0);
  });

  it("a shortage on a later item rolls back the earlier items of the same transaction", async () => {
    const first = await saleItemFor("Cono simple", 1);
    const second = await saleItemFor("Canasta de waffle", 50);
    const before = await snapshot();
    await expect(state.app!.uow.write(async (tx) => {
      const repo = new DrizzleInventoryRepository(tx);
      const ledger = new DrizzleInventoryLedger(tx);
      await consumeRecipe(repo, ledger, first);
      await consumeRecipe(repo, ledger, second);
    })).rejects.toBeInstanceOf(InsufficientStockError);
    expect(await snapshot()).toEqual(before);
  });

  it("the SQL guard refuses a decrement the stale plan missed (stock never below 0)", async () => {
    const item = await saleItemFor("Cono simple", 1);
    const cono = await supplyByName("Cono de galleta");
    // A repository that reports more stock than there is, as a stale read would.
    const error = await state.app!.uow.write(async (tx) => {
      const real = new DrizzleInventoryRepository(tx);
      const stale = Object.assign(Object.create(real) as DrizzleInventoryRepository, {
        findSupplies: async (ids: readonly number[]) => (await real.findSupplies(ids)).map((s) => ({ ...s, stockQty: 1_000_000 })),
      });
      return consumeRecipe(stale, new DrizzleInventoryLedger(tx), { ...item, quantity: cono.stockQty + 1 });
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(InsufficientStockError);
    expect((await supplyByName("Cono de galleta")).stockQty).toBe(cono.stockQty);
  });

  it("a product without a recipe consumes nothing", async () => {
    const copa = await productByName("Copa Mix");
    await t.db.delete(recipeItems).where(eq(recipeItems.productId, copa.id));
    expect(await consume(await saleItemFor("Copa Mix", 1))).toEqual([]);
  });
});
