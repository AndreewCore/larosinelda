import { fileURLToPath } from "node:url";
import { and, eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  checkoutOperations,
  customers,
  inventoryMovements,
  invoiceSequence,
  invoices,
  paymentAttempts,
  products,
  recipeItems,
  saleItems,
  sales,
  settings,
  supplies,
  users,
} from "@/db/schema";
import { fileSeedAssets, runSeed, seedConfigFromEnv } from "@/db/seed";
import { ScryptPasswordHasher } from "@/modules/auth/infrastructure/scrypt-password-hasher";
import { DrizzleInventoryLedger } from "@/modules/inventory/infrastructure/drizzle-inventory-ledger";
import { DrizzleInventoryRepository } from "@/modules/inventory/infrastructure/drizzle-inventory-repository";
import { CheckoutService, type ApprovedBody, type CheckoutErrorBody, type CheckoutServiceDeps, type CheckoutStep } from "@/modules/sales/application/checkout-service";
import type { CheckoutStore } from "@/modules/sales/application/ports";
import { normalizeCheckout, type CheckoutRequest } from "@/modules/sales/domain/normalize";
import { quoteOrder, type Discount } from "@/modules/sales/domain/pricing";
import { DrizzleCheckoutStore } from "@/modules/sales/infrastructure/drizzle-checkout-store";
import { createContainer, systemClock, type Container } from "@/shared/container";
import type { DbExecutor } from "@/shared/db/client";
import { FakeImageStorage } from "@/shared/images/adapters";
import { assertLedgerConsistent } from "./helpers/ledger";
import { createTestDatabase, type TestDatabase } from "./helpers/test-db";

// The real checkout route with only the DAL's cookie read and the container
// replaced (as in inventory.test.ts): guards, DTO, service, ledger and every
// database constraint and trigger are real. Tests that need to interleave
// another request build the service directly with a wrapped store.
const state = vi.hoisted(() => ({ app: null as Container | null, token: undefined as string | undefined }));
vi.mock("@/shared/container", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/container")>()),
  getContainer: () => state.app!,
}));
vi.mock("@/shared/auth/dal", async () => {
  const { createAuthGuard } = await import("@/shared/auth/guard");
  return createAuthGuard(async () => state.token, (token) => state.app!.auth.resolveSession(token));
});

const checkoutRoute = await import("@/app/api/sales/checkout/route");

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
let cashierId: number;
let failAt: CheckoutStep | null;

beforeEach(async () => {
  t = await createTestDatabase();
  const images = new FakeImageStorage();
  failAt = null;
  state.app = createContainer(t, { hasher }, {
    images,
    checkoutHooks: {
      onStep: (step) => {
        if (step === failAt) throw new Error(`injected failure at ${step}`);
      },
    },
  });
  await runSeed(t, config, hasher, { images, assets });
  const login = (email: string, password: string) => state.app!.auth.login({ email, password }).then((r) => r.token);
  tokens = { admin: await login(config.admin.email, config.admin.password), cashier: await login(config.cashier.email, config.cashier.password) };
  cashierId = (await t.db.select({ id: users.id }).from(users).where(eq(users.email, config.cashier.email)))[0].id;
});
afterEach(async () => {
  await assertLedgerConsistent(t.db);
  state.token = undefined;
  t.close();
});

type Body = ApprovedBody & CheckoutErrorBody;
let keyCounter = 0;
const newKey = () => `test-key-${++keyCounter}-${Date.now()}`;

/** POST /api/sales/checkout as `as`, with `key` as Idempotency-Key (null: no header). */
async function checkout(body: unknown, { key = newKey(), as = "cashier" }: { key?: string | null; as?: "admin" | "cashier" | "anon" } = {}) {
  state.token = as === "anon" ? undefined : tokens[as];
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (key !== null) headers["idempotency-key"] = key;
  const res = await checkoutRoute.POST(new Request("http://localhost/api/sales/checkout", { method: "POST", headers, body: JSON.stringify(body) }), {} as never);
  return { status: res.status, headers: res.headers, body: (await res.json()) as Body, key };
}

const productByName = async (name: string) => (await t.db.select().from(products).where(eq(products.name, name)))[0];
const supplyByName = async (name: string) => (await t.db.select().from(supplies).where(eq(supplies.name, name)))[0];

/** The total the POS would show for `lines`, from the current catalog and IVA. */
async function totalFor(lines: { productId: number; quantity: number }[], discount: Discount = { type: "NONE" }) {
  const [s] = await t.db.select().from(settings);
  const priced = await Promise.all(lines.map(async (l) => ({ ...l, unitPriceCents: (await t.db.select().from(products).where(eq(products.id, l.productId)))[0].priceCents })));
  return quoteOrder(priced, discount, s.ivaRateBp).totalCents;
}

/** A valid order of `quantity` × product `name`, paid with `payment` (cash: exact amount + `extraCash`). */
async function order(name: string, quantity: number, payment: "CASH" | "CARD_OK" | "CARD_FUNDS" | "CARD_BLOCKED" | "TRANSFER", extra: Partial<CheckoutRequest> & { extraCash?: number } = {}) {
  const product = await productByName(name);
  const lines = extra.lines ?? [{ productId: product.id, quantity }];
  const expectedTotalCents = await totalFor(lines, (extra.discount as Discount) ?? { type: "NONE" });
  const pay =
    payment === "CASH"
      ? { method: "CASH" as const, tenderedCents: expectedTotalCents + (extra.extraCash ?? 0) }
      : payment === "TRANSFER"
        ? { method: "TRANSFER" as const, reference: "trf 778899" }
        : { method: "TEST_CARD" as const, testCardId: ({ CARD_OK: "DEMO_APPROVED", CARD_FUNDS: "DEMO_DECLINED_FUNDS", CARD_BLOCKED: "DEMO_DECLINED_BLOCKED" } as const)[payment] };
  const rest: Partial<CheckoutRequest> & { extraCash?: number } = { ...extra };
  delete rest.extraCash;
  return { lines, payment: pay, expectedTotalCents, ...rest } as CheckoutRequest;
}

/** Row counts that a failed checkout must leave untouched (R2, R3). */
async function counts() {
  const n = async (q: Promise<{ n: number }[]>) => (await q)[0].n;
  return {
    sales: await n(t.db.select({ n: sql<number>`count(*)` }).from(sales)),
    saleItems: await n(t.db.select({ n: sql<number>`count(*)` }).from(saleItems)),
    invoices: await n(t.db.select({ n: sql<number>`count(*)` }).from(invoices)),
    approved: await n(t.db.select({ n: sql<number>`count(*)` }).from(paymentAttempts).where(eq(paymentAttempts.status, "APPROVED"))),
    movements: await n(t.db.select({ n: sql<number>`count(*)` }).from(inventoryMovements).where(eq(inventoryMovements.type, "SALE_OUT"))),
    stock: (await t.db.select({ id: supplies.id, q: supplies.stockQty }).from(supplies)).map((r) => `${r.id}:${r.q}`).join(","),
    sequence: (await t.db.select().from(invoiceSequence))[0]?.lastValue ?? 0,
  };
}

const operation = async (key: string) => (await t.db.select().from(checkoutOperations).where(eq(checkoutOperations.idempotencyKey, key)))[0];
const attemptsOf = async (operationId: number) => t.db.select().from(paymentAttempts).where(eq(paymentAttempts.operationId, operationId));

/** A service over the test database whose store can be wrapped to interleave "another request". */
function serviceWith(
  wrap: (store: CheckoutStore, executor: DbExecutor) => CheckoutStore,
  overrides: Partial<CheckoutServiceDeps> = {},
) {
  return new CheckoutService({
    db: t.db,
    uow: state.app!.uow,
    store: (executor) => wrap(new DrizzleCheckoutStore(executor), executor),
    inventory: (executor) => new DrizzleInventoryRepository(executor),
    ledger: (tx) => new DrizzleInventoryLedger(tx),
    clock: systemClock,
    ...overrides,
  });
}

describe("POST /api/sales/checkout: access and validation", () => {
  it("401 anonymous; 422 without Idempotency-Key or with a foreign field; admin and cashier can sell", async () => {
    const body = await order("Copa Tropical", 1, "CASH");
    expect((await checkout(body, { as: "anon" })).status).toBe(401);
    const noKey = await checkout(body, { key: null });
    expect(noKey.status).toBe(422);
    const foreign = await checkout({ ...body, payment: { ...body.payment, testCardId: "DEMO_APPROVED" } });
    expect(foreign.status).toBe(422);
    expect((await counts()).sales).toBe(0);
    expect((await checkout(body, { as: "admin" })).status).toBe(201);
    expect((await checkout(body, { as: "cashier" })).status).toBe(201);
  });
});

describe("approved checkout (M2, M3, M5, T12)", () => {
  it("cash with change: sale, snapshots, invoice, APPROVED attempt, COMPLETED operation and SALE_OUT per supply", async () => {
    const copa = await productByName("Copa Tropical");
    const recipe = await t.db.select().from(recipeItems).where(eq(recipeItems.productId, copa.id));
    const stockBefore = new Map((await t.db.select().from(supplies)).map((s) => [s.id, s.stockQty]));
    const body = await order("Copa Tropical", 2, "CASH", { extraCash: 451 });

    const res = await checkout(body);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: "APPROVED", invoice: { number: "001-001-000000001" }, payment: { method: "CASH", simulated: true, changeCents: 451 } });
    expect(res.body.totals.totalCents).toBe(body.expectedTotalCents);

    const [sale] = await t.db.select().from(sales);
    expect(sale).toMatchObject({ cashierId, totalCents: body.expectedTotalCents, ivaRateBp: 1500, status: "COMPLETED", settingsVersion: 1 });
    const [item] = await t.db.select().from(saleItems);
    expect(item).toMatchObject({ productId: copa.id, productName: copa.name, productVersion: copa.version, unitPriceCents: copa.priceCents, quantity: 2 });
    const [invoice] = await t.db.select().from(invoices);
    expect(invoice).toMatchObject({ saleId: sale.id, isFinalConsumer: true, customerName: "CONSUMIDOR FINAL", totalCents: sale.totalCents, paymentMethod: "CASH" });
    const op = await operation(res.key!);
    expect(op).toMatchObject({ state: "COMPLETED", saleId: sale.id, generation: 1, resultStatus: 201 });
    const [attempt] = await attemptsOf(op.id);
    expect(attempt).toMatchObject({ status: "APPROVED", simulatedDecision: "APPROVED", saleId: sale.id, amountCents: sale.totalCents, changeCents: 451 });

    // M5: the sale discounted exactly its recipe, one SALE_OUT per supply, linked to the sale.
    const movements = await t.db.select().from(inventoryMovements).where(eq(inventoryMovements.type, "SALE_OUT"));
    expect(movements).toHaveLength(new Set(recipe.map((r) => r.supplyId)).size);
    for (const m of movements) {
      const needed = recipe.filter((r) => r.supplyId === m.supplyId).reduce((a, r) => a + r.quantity * 2, 0);
      expect(m).toMatchObject({ saleId: sale.id, saleItemId: item.id, quantity: needed, direction: -1 });
      expect((await t.db.select().from(supplies).where(eq(supplies.id, m.supplyId)))[0].stockQty).toBe(stockBefore.get(m.supplyId)! - needed);
    }
  });

  it("test card approved and transfer (reference normalised); identified customer frozen on the invoice", async () => {
    const card = await checkout(await order("Copa Tropical", 1, "CARD_OK"));
    expect(card.status).toBe(201);
    expect(card.body.payment).toMatchObject({ method: "TEST_CARD", testCardId: "DEMO_APPROVED", label: "Tarjeta demo · aprobada" });

    const customer = { type: "IDENTIFIED" as const, idType: "CEDULA" as const, idNumber: "17 1234 5678", name: "  Cliente   Demo " };
    const transfer = await checkout(await order("Copa Tropical", 1, "TRANSFER", { customer }));
    expect(transfer.status).toBe(201);
    expect(transfer.body.payment.transferReference).toBe("TRF778899");
    expect(transfer.body.invoice.number).toBe("001-001-000000002");
    const inv = (await t.db.select().from(invoices).where(eq(invoices.number, "001-001-000000002")))[0];
    expect(inv).toMatchObject({ isFinalConsumer: false, customerIdType: "CEDULA", customerIdNumber: "1712345678", customerName: "Cliente Demo", paymentMethod: "TRANSFER" });
    expect(await t.db.select().from(customers)).toHaveLength(1);
  });

  it("discounts: percentage and amount are frozen on the sale and spread over its lines", async () => {
    const a = await productByName("Copa Tropical");
    const b = await productByName("Banana Split");
    const lines = [{ productId: a.id, quantity: 1 }, { productId: b.id, quantity: 2 }];
    const pct = await checkout(await order("", 0, "CARD_OK", { lines, discount: { type: "PERCENT", bp: 1000 } }));
    expect(pct.status).toBe(201);
    const amt = await checkout(await order("", 0, "CASH", { lines, discount: { type: "AMOUNT", cents: 101 } }));
    expect(amt.status).toBe(201);
    const [s1, s2] = await t.db.select().from(sales).orderBy(sales.id);
    expect(s1).toMatchObject({ discountType: "PERCENT", discountValue: 1000 });
    expect(s2).toMatchObject({ discountType: "AMOUNT", discountValue: 101, discountCents: 101 });
    for (const s of [s1, s2]) {
      const items = await t.db.select().from(saleItems).where(eq(saleItems.saleId, s.id));
      expect(items.reduce((x, i) => x + i.lineDiscountCents, 0)).toBe(s.discountCents);
      expect(items.reduce((x, i) => x + i.lineSubtotalCents, 0)).toBe(s.subtotalCents);
    }
  });
});

describe("idempotency (T6)", () => {
  it("same key and body → the same stored result, replayed, one sale; different body → 422", async () => {
    const body = await order("Copa Tropical", 1, "CASH");
    const key = newKey();
    const first = await checkout(body, { key });
    const again = await checkout(body, { key });
    expect(again.status).toBe(201);
    expect(again.headers.get("idempotent-replayed")).toBe("true");
    expect(again.body).toEqual(first.body);
    expect((await counts()).sales).toBe(1);

    // Same products, more cash tendered: a different sale for the same key.
    const other = await checkout({ ...body, payment: { method: "CASH", tenderedCents: body.expectedTotalCents + 100 } }, { key });
    expect(other.status).toBe(422);
    expect(other.body.error.code).toBe("IDEMPOTENCY_KEY_REUSED");
    expect((await counts()).sales).toBe(1);
  });

  it("a double tap (two concurrent requests, same key) sells once", async () => {
    const body = await order("Copa Tropical", 1, "CARD_OK");
    const key = newKey();
    const results = await Promise.all([checkout(body, { key }), checkout(body, { key })]);
    expect(results.map((r) => r.status).sort()).toEqual(expect.arrayContaining([201]));
    for (const r of results) expect([201, 409]).toContain(r.status);
    const waiting = results.find((r) => r.status === 409);
    if (waiting) {
      expect(waiting.body.error.code).toBe("IN_PROGRESS");
      expect(Number(waiting.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
    }
    expect((await counts()).sales).toBe(1);
    expect((await checkout(body, { key })).status).toBe(201);
  });

  it("concurrent sales with different keys never oversell (12 baskets in stock, 15 attempted)", async () => {
    const results = await Promise.all(Array.from({ length: 15 }, async () => checkout(await order("Canasta de waffle", 1, "CARD_OK"))));
    expect(results.filter((r) => r.status === 201)).toHaveLength(12);
    expect(results.filter((r) => r.status === 409).every((r) => r.body.error.code === "INSUFFICIENT_STOCK")).toBe(true);
    expect((await supplyByName("Canasta de waffle")).stockQty).toBe(0);
  });
});

describe("failures leave no sale (R2, R3, M5, T9)", () => {
  it("declined test card keeps a REJECTED attempt and writes no sale, invoice or movement (R3); replay is the same 402", async () => {
    for (const card of ["CARD_FUNDS", "CARD_BLOCKED"] as const) {
      const before = await counts();
      const res = await checkout(await order("Copa Tropical", 1, card));
      expect(res.status).toBe(402);
      expect(res.body.error).toMatchObject({ code: "PAYMENT_DECLINED", declineCode: card === "CARD_FUNDS" ? "INSUFFICIENT_FUNDS" : "CARD_BLOCKED" });
      expect(res.body.error.message).not.toMatch(/reembolso|reverso/i);
      expect(await counts()).toEqual(before);
      const op = await operation(res.key!);
      expect(op.state).toBe("REJECTED");
      const attempts = await attemptsOf(op.id);
      expect(attempts).toHaveLength(1);
      expect(attempts[0]).toMatchObject({ status: "REJECTED", simulatedDecision: "DECLINED", saleId: null });
      expect((await checkout(await order("Copa Tropical", 1, card), { key: res.key! })).status).toBe(402);
    }
  });

  it("without stock: 409 INSUFFICIENT_STOCK naming the supply, nothing written, no attempt", async () => {
    const before = await counts();
    const res = await checkout(await order("Canasta de waffle", 13, "CASH"));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("INSUFFICIENT_STOCK");
    expect(res.body.error.shortages).toEqual([expect.objectContaining({ name: "Canasta de waffle", required: 13, available: 12 })]);
    expect(await counts()).toEqual(before);
    const op = await operation(res.key!);
    expect(op.state).toBe("FAILED");
    expect(await attemptsOf(op.id)).toHaveLength(0);
  });

  it("stock gone between the quote and the transaction: rolled back, attempt CHECKOUT_FAILED/INSUFFICIENT_STOCK", async () => {
    const lying = serviceWith((store) => store, {
      // Outside the transaction the repository reports plenty of stock; inside it, the truth.
      inventory: (executor) => {
        const real = new DrizzleInventoryRepository(executor);
        if (executor !== t.db) return real;
        return Object.assign(Object.create(real), { findSupplies: async (ids: number[]) => (await real.findSupplies(ids)).map((s) => ({ ...s, stockQty: 1_000_000 })) });
      },
    });
    const before = await counts();
    const res = await lying.checkout({ idempotencyKey: newKey(), request: await order("Canasta de waffle", 13, "CARD_OK"), cashierId });
    expect(res.status).toBe(409);
    expect((res.body as CheckoutErrorBody).error.code).toBe("INSUFFICIENT_STOCK");
    expect(await counts()).toEqual(before);
    const [attempt] = await t.db.select().from(paymentAttempts);
    expect(attempt).toMatchObject({ status: "CHECKOUT_FAILED", failureCode: "INSUFFICIENT_STOCK" });
  });

  it("PRICE_CHANGED when the POS total is stale: the fresh quote comes back, nothing written", async () => {
    const body = await order("Copa Tropical", 1, "CARD_OK");
    const res = await checkout({ ...body, expectedTotalCents: body.expectedTotalCents - 1 });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("PRICE_CHANGED");
    expect(res.body.error.quote?.totalCents).toBe(body.expectedTotalCents);
    expect((await counts()).sales).toBe(0);
  });

  it.each([
    ["product version", sql`UPDATE products SET version = version + 1`],
    ["IVA settings version", sql`UPDATE settings SET version = version + 1`],
  ])("CATALOG_CHANGED (T9) when the %s moves after the quote: rollback, attempt CHECKOUT_FAILED/CATALOG_CHANGED", async (_what, bump) => {
    const svc = serviceWith((store, executor) =>
      executor !== t.db
        ? store
        : Object.assign(Object.create(store), {
            insertPendingAttempt: async (a: Parameters<CheckoutStore["insertPendingAttempt"]>[0]) => {
              await t.db.run(bump); // another admin edits the catalog while this payment is simulated
              return store.insertPendingAttempt(a);
            },
          }),
    );
    const before = await counts();
    const res = await svc.checkout({ idempotencyKey: newKey(), request: await order("Copa Tropical", 1, "CARD_OK"), cashierId });
    expect(res.status).toBe(409);
    expect((res.body as CheckoutErrorBody).error.code).toBe("CATALOG_CHANGED");
    expect(await counts()).toEqual(before);
    const [attempt] = await t.db.select().from(paymentAttempts);
    expect(attempt).toMatchObject({ status: "CHECKOUT_FAILED", failureCode: "CATALOG_CHANGED", saleId: null });
  });

  it.each(["afterSaleItems", "afterLedger", "afterInvoice"] as const)(
    "R2: a failure injected %s rolls back sale, items, invoice, movements, stock and the invoice number",
    async (step) => {
      failAt = step;
      const before = await counts();
      const res = await checkout(await order("Copa Tropical", 2, "CASH"));
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe("DB_ERROR");
      expect(res.body.error.message).toMatch(/no se realizó ningún cobro/);
      expect(await counts()).toEqual(before);
      const op = await operation(res.key!);
      expect(op).toMatchObject({ state: "FAILED", saleId: null });
      const [attempt] = await attemptsOf(op.id);
      expect(attempt).toMatchObject({ status: "CHECKOUT_FAILED", failureCode: "DB_ERROR", saleId: null });

      failAt = null; // the next sale takes the first invoice number: nothing was consumed
      const ok = await checkout(await order("Copa Tropical", 1, "CASH"));
      expect(ok.body.invoice.number).toBe("001-001-000000001");
    },
  );
});

describe("leases, fencing and recovery (T5, T7, T8)", () => {
  /** Makes the lease of `key`'s operation expire now, as if its request had died. */
  const expire = (key: string) => t.db.update(checkoutOperations).set({ leaseExpiresAtMs: 0 }).where(eq(checkoutOperations.idempotencyKey, key));

  it("T7: recovered while the payment was being simulated → the old owner's transaction is fenced out; nothing sold", async () => {
    const key = newKey();
    const request = await order("Copa Tropical", 1, "CARD_OK");
    const svc: CheckoutService = serviceWith((store, executor) =>
      executor !== t.db
        ? store
        : Object.assign(Object.create(store), {
            insertPendingAttempt: async (a: Parameters<CheckoutStore["insertPendingAttempt"]>[0]) => {
              const id = await store.insertPendingAttempt(a);
              await expire(key);
              await svc.recover(a.operationId); // another request takes over (generation 2)
              return id;
            },
          }),
    );
    const before = await counts();
    const res = await svc.checkout({ idempotencyKey: key, request, cashierId });
    expect(res.status).toBe(409);
    expect((res.body as CheckoutErrorBody).error.code).toBe("INTERRUPTED");
    expect(await counts()).toEqual(before);
    const op = await operation(key);
    expect(op).toMatchObject({ state: "FAILED", generation: 2, saleId: null });
    const attempts = await attemptsOf(op.id);
    expect(attempts).toHaveLength(1);
    expect(attempts[0]).toMatchObject({ status: "CHECKOUT_FAILED", failureCode: "INTERRUPTED", operationGeneration: 1 });
  });

  it("T5: ownership lost before the PENDING attempt → no attempt is created", async () => {
    const key = newKey();
    const svc: CheckoutService = serviceWith((store, executor) =>
      executor !== t.db
        ? store
        : Object.assign(Object.create(store), {
            insertPendingAttempt: async (a: Parameters<CheckoutStore["insertPendingAttempt"]>[0]) => {
              await expire(key);
              await svc.recover(a.operationId);
              return store.insertPendingAttempt(a);
            },
          }),
    );
    const res = await svc.checkout({ idempotencyKey: key, request: await order("Copa Tropical", 1, "CASH"), cashierId });
    expect((res.body as CheckoutErrorBody).error.code).toBe("INTERRUPTED");
    expect(await attemptsOf((await operation(key)).id)).toHaveLength(0);
  });

  it("T8: same key after the request died → live lease answers 409 IN_PROGRESS; expired lease is closed as INTERRUPTED, never re-run", async () => {
    const body = await order("Copa Tropical", 1, "CASH");
    const key = newKey();
    // A request that died after claiming and recording its PENDING attempt.
    const hash = CheckoutService.requestHash(normalizeCheckout(body, cashierId));
    const store = new DrizzleCheckoutStore(t.db);
    const claimed = (await store.claim({ idempotencyKey: key, requestHash: hash, cashierId, leaseMs: 60_000 }))!;
    await store.insertPendingAttempt({ operationId: claimed.id, generation: 1, method: "CASH", amountCents: body.expectedTotalCents, tenderedCents: body.expectedTotalCents, changeCents: 0, testCardId: null, transferReference: null });

    const waiting = await checkout(body, { key });
    expect(waiting.status).toBe(409);
    expect(waiting.body.error.code).toBe("IN_PROGRESS");
    expect(Number(waiting.headers.get("retry-after"))).toBeGreaterThan(50);

    await expire(key);
    const before = await counts();
    const recovered = await checkout(body, { key });
    expect(recovered.status).toBe(409);
    expect(recovered.body.error.code).toBe("INTERRUPTED");
    expect(await counts()).toEqual(before);
    const op = await operation(key);
    expect(op).toMatchObject({ state: "FAILED", generation: 2 });
    expect((await attemptsOf(op.id))[0]).toMatchObject({ status: "CHECKOUT_FAILED", failureCode: "INTERRUPTED" });
    // Terminal now: replayed, even once the lease is long gone.
    const replay = await checkout(body, { key });
    expect(replay.headers.get("idempotent-replayed")).toBe("true");
    expect(replay.body.error.code).toBe("INTERRUPTED");
  });

  it("a completed operation is never taken over, even with an expired lease", async () => {
    const body = await order("Copa Tropical", 1, "CASH");
    const first = await checkout(body);
    await expire(first.key!);
    const again = await checkout(body, { key: first.key! });
    expect(again.status).toBe(201);
    expect(again.body).toEqual(first.body);
    expect((await operation(first.key!)).generation).toBe(1);
    expect(await t.db.select().from(paymentAttempts).where(and(eq(paymentAttempts.status, "APPROVED")))).toHaveLength(1);
  });
});
