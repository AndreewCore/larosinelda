import { fileURLToPath } from "node:url";
import { and, asc, eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkoutOperations, paymentAttempts, products, saleItems, sales, settings, supplies, users } from "@/db/schema";
import { fileSeedAssets, runSeed, seedConfigFromEnv } from "@/db/seed";
import { ScryptPasswordHasher } from "@/modules/auth/infrastructure/scrypt-password-hasher";
import type { DaySummary, InterruptResult } from "@/modules/dashboard/application/dashboard-service";
import type { StaleOperation } from "@/modules/dashboard/application/ports";
import { CheckoutService, type ApprovedBody, type CheckoutStep } from "@/modules/sales/application/checkout-service";
import { normalizeCheckout, type CheckoutRequest } from "@/modules/sales/domain/normalize";
import { quoteOrder } from "@/modules/sales/domain/pricing";
import { DrizzleCheckoutStore } from "@/modules/sales/infrastructure/drizzle-checkout-store";
import { createContainer, type Container } from "@/shared/container";
import { FakeImageStorage } from "@/shared/images/adapters";
import { assertLedgerConsistent } from "./helpers/ledger";
import { createTestDatabase, type TestDatabase } from "./helpers/test-db";

// The real dashboard, recovery, checkout and void routes with only the DAL's
// cookie read and the container replaced (as in billing.test.ts). The panel's
// figures are checked against a recount done here in JS from the raw rows,
// independent of the SQL aggregates under test (M6: «cifras coinciden con
// ventas registradas»).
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
const voidRoute = await import("@/app/api/invoices/[id]/void/route");
const dashboardRoute = await import("@/app/api/dashboard/route");
const interruptRoute = await import("@/app/api/sales/operations/[id]/interrupt/route");
const kitchenRoute = await import("@/app/api/kitchen/[saleId]/route");

const hasher = new ScryptPasswordHasher({ N: 2 ** 10, r: 8, p: 1, keyLength: 32, saltLength: 16 });
const config = seedConfigFromEnv({
  SEED_ADMIN_EMAIL: "admin@rosinelda.test",
  SEED_ADMIN_PASSWORD: "admin-demo-123",
  SEED_CASHIER_EMAIL: "cajero@rosinelda.test",
  SEED_CASHIER_PASSWORD: "cajero-demo-123",
});
const assets = fileSeedAssets(fileURLToPath(new URL("../../assets/images", import.meta.url)));

type As = "admin" | "cashier" | "anon";
type ErrorBody = { error: { code: string; message: string } };
type Pay = "CASH" | "CARD_OK" | "CARD_FUNDS" | "TRANSFER";
type Discount = { type: "NONE" } | { type: "PERCENT"; bp: number } | { type: "AMOUNT"; cents: number };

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

// --- Ecuador's calendar, written independently of the code under test (UTC−5, no DST). ---
const HOUR = 3_600_000;
/** Epoch ms of Ecuador's local time `hh:mm:ss.ms` on `day`. */
const ecuador = (day: string, h = 0, m = 0, s = 0, ms = 0) => {
  const [y, mo, d] = day.split("-").map(Number);
  return Date.UTC(y, mo - 1, d, h + 5, m, s, ms);
};
const DAY = "2026-12-10";
const PREV = "2026-12-09";
const NEXT = "2026-12-11";

let keyCounter = 0;
const productId = async (name: string) => (await t.db.select({ id: products.id }).from(products).where(eq(products.name, name)))[0].id;

/** A checkout body for `lines` (product name → quantity), priced from the current catalog and IVA. */
async function order(lines: [string, number][], pay: Pay, discount: Discount = { type: "NONE" }): Promise<CheckoutRequest> {
  const [s] = await t.db.select().from(settings);
  const priced = await Promise.all(
    lines.map(async ([name, quantity]) => {
      const [p] = await t.db.select().from(products).where(eq(products.name, name));
      return { productId: p.id, quantity, unitPriceCents: p.priceCents };
    }),
  );
  const expectedTotalCents = quoteOrder(priced, discount, s.ivaRateBp).totalCents;
  const payment =
    pay === "CASH"
      ? { method: "CASH", tenderedCents: expectedTotalCents }
      : pay === "TRANSFER"
        ? { method: "TRANSFER", reference: "TRF20001" }
        : { method: "TEST_CARD", testCardId: pay === "CARD_OK" ? "DEMO_APPROVED" : "DEMO_DECLINED_FUNDS" };
  return {
    lines: priced.map(({ productId, quantity }) => ({ productId, quantity })),
    payment,
    expectedTotalCents,
    ...(discount.type === "NONE" ? {} : { discount }),
  } as CheckoutRequest;
}

/** POST /api/sales/checkout as the cashier; returns status and body. */
async function checkout(body: CheckoutRequest) {
  state.token = tokens.cashier;
  const res = await checkoutRoute.POST(
    new Request("http://localhost/api/sales/checkout", {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": `dash-key-${++keyCounter}-${Date.now()}` },
      body: JSON.stringify(body),
    }),
    {} as never,
  );
  return { status: res.status, body: (await res.json()) as ApprovedBody & ErrorBody };
}

/** Sells through the real route and moves the sale to `atMs` (sales.created_at has no UPDATE trigger). */
async function sellAt(atMs: number, lines: [string, number][], pay: Exclude<Pay, "CARD_FUNDS">, discount?: Discount): Promise<ApprovedBody> {
  const res = await checkout(await order(lines, pay, discount));
  expect(res.status).toBe(201);
  await t.db.update(sales).set({ createdAt: atMs }).where(eq(sales.id, res.body.saleId));
  return res.body;
}

async function voidInvoice(invoiceId: number) {
  state.token = tokens.admin;
  const res = await voidRoute.POST(
    new Request(`http://localhost/api/invoices/${invoiceId}/void`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reason: "Cliente devolvió el pedido completo" }),
    }),
    { params: Promise.resolve({ id: String(invoiceId) }) },
  );
  expect(res.status).toBe(200);
}

async function dashboard(query = "", as: As = "admin") {
  state.token = as === "anon" ? undefined : tokens[as];
  const res = await dashboardRoute.GET(new Request(`http://localhost/api/dashboard${query}`), {} as never);
  return { status: res.status, body: (await res.json()) as DaySummary & ErrorBody };
}

async function interrupt(id: number | string, as: As = "admin") {
  state.token = as === "anon" ? undefined : tokens[as];
  const res = await interruptRoute.POST(new Request(`http://localhost/api/sales/operations/${id}/interrupt`, { method: "POST" }), {
    params: Promise.resolve({ id: String(id) }),
  });
  return { status: res.status, body: (await res.json()) as InterruptResult & ErrorBody };
}

/**
 * The panel's figures recomputed in JS from every row of sales, sale_items
 * and payment_attempts: no SQL aggregate, no code from the dashboard module.
 */
async function recompute(day: string) {
  const from = ecuador(day);
  const to = from + 24 * HOUR;
  const allSales = await t.db.select().from(sales);
  const daySales = allSales.filter((s) => s.createdAt >= from && s.createdAt < to);
  const completed = daySales.filter((s) => s.status === "COMPLETED");
  const completedIds = new Set(completed.map((s) => s.id));
  const attempts = await t.db.select().from(paymentAttempts);

  const methods = (["CASH", "TEST_CARD", "TRANSFER"] as const).map((method) => {
    const ofMethod = completed.filter((s) => attempts.filter((a) => a.saleId === s.id && a.status === "APPROVED").map((a) => a.method).includes(method));
    return { method, salesCount: ofMethod.length, totalCents: ofMethod.reduce((sum, s) => sum + s.totalCents, 0) };
  });

  const items = (await t.db.select().from(saleItems).orderBy(asc(saleItems.id))).filter((i) => completedIds.has(i.saleId));
  const byProduct = new Map<number, { productId: number; name: string; categoryName: string; units: number; revenueCents: number }>();
  for (const i of items) {
    const p = byProduct.get(i.productId) ?? { productId: i.productId, name: "", categoryName: "", units: 0, revenueCents: 0 };
    byProduct.set(i.productId, { ...p, name: i.productName, categoryName: i.categoryName, units: p.units + i.quantity, revenueCents: p.revenueCents + i.lineTotalCents });
  }
  const all = [...byProduct.values()];
  const topByUnits = [...all].sort((a, b) => b.units - a.units || b.revenueCents - a.revenueCents || a.productId - b.productId).slice(0, 5);
  const topByRevenue = [...all].sort((a, b) => b.revenueCents - a.revenueCents || b.units - a.units || a.productId - b.productId).slice(0, 5);

  return {
    sales: {
      salesCount: completed.length,
      totalCents: completed.reduce((sum, s) => sum + s.totalCents, 0),
      voidedCount: daySales.filter((s) => s.status === "VOIDED").length,
    },
    methods,
    topByUnits,
    topByRevenue,
  };
}

/** A request that died after claiming its key and recording a PENDING attempt (as in checkout.test.ts T8). */
async function stuckOperation({ expired }: { expired: boolean }) {
  const body = await order([["Copa Tropical", 1]], "CASH");
  const store = new DrizzleCheckoutStore(t.db);
  const claimed = (await store.claim({
    idempotencyKey: `stuck-${++keyCounter}-${Date.now()}`,
    requestHash: CheckoutService.requestHash(normalizeCheckout(body, cashierId)),
    cashierId,
    leaseMs: 60_000,
  }))!;
  await store.insertPendingAttempt({ operationId: claimed.id, generation: 1, method: "CASH", amountCents: body.expectedTotalCents, tenderedCents: body.expectedTotalCents, changeCents: 0, testCardId: null, transferReference: null });
  if (expired) await t.db.update(checkoutOperations).set({ leaseExpiresAtMs: 0 }).where(eq(checkoutOperations.id, claimed.id));
  return claimed.id;
}

const operation = async (id: number) => (await t.db.select().from(checkoutOperations).where(eq(checkoutOperations.id, id)))[0];
const attemptsOf = (operationId: number) => t.db.select().from(paymentAttempts).where(eq(paymentAttempts.operationId, operationId)).orderBy(asc(paymentAttempts.id));
const saleCount = async () => (await t.db.select({ n: sql<number>`count(*)` }).from(sales))[0].n;

describe("access (M7: the panel and the recovery are for the administrator)", () => {
  it("anonymous gets 401 and the cashier 403 on the panel; invalid days are 422", async () => {
    expect((await dashboard("", "anon")).status).toBe(401);
    expect((await dashboard("", "cashier")).status).toBe(403);
    expect((await dashboard()).status).toBe(200);
    for (const day of ["2026-02-31", "10-12-2026", "hoy"]) {
      const res = await dashboard(`?day=${day}`);
      expect(res.status, day).toBe(422);
      expect(res.body.error.code).toBe("VALIDATION_FAILED");
    }
  });
});

describe("day figures (M6) match an independent recount of the registered sales", () => {
  it("seeded day with every method, a void, a rejection, a failed checkout and sales on both sides of Ecuador's midnight", async () => {
    // Inside DAY: from 00:00:00.000 to 23:59:59.999 Ecuador time.
    await sellAt(ecuador(DAY, 0, 0, 0, 0), [["Copa Tropical", 2]], "CASH");
    await sellAt(ecuador(DAY, 12), [["Copa Rosinelda", 1], ["Cono doble", 3]], "CARD_OK");
    await sellAt(ecuador(DAY, 15), [["Cono simple", 4], ["Copa Tropical", 1]], "TRANSFER", { type: "PERCENT", bp: 1_000 });
    await sellAt(ecuador(DAY, 23, 59, 59, 999), [["Copa Amor", 1]], "CASH", { type: "AMOUNT", cents: 50 });
    // Voided the same day: out of every total, counted apart.
    const voided = await sellAt(ecuador(DAY, 10), [["Copa Mix", 5]], "TRANSFER");
    await voidInvoice(voided.invoice.id);
    // One millisecond on each side of DAY.
    await sellAt(ecuador(PREV, 23, 59, 59, 999), [["Copa Payaso", 7]], "CASH");
    await sellAt(ecuador(NEXT, 0, 0, 0, 0), [["Copa Payaso", 9]], "CARD_OK");
    // A declined card: its attempt is REJECTED and there is no sale.
    const declined = await checkout(await order([["Copa Rosinelda", 3]], "CARD_FUNDS"));
    expect(declined.status).toBe(402);
    // An approval that never became a sale: CHECKOUT_FAILED, nothing written.
    failAt = "afterInvoice";
    const failed = await checkout(await order([["Copa Rosinelda", 2]], "CASH"));
    failAt = null;
    expect(failed.status).toBe(503);
    expect((await t.db.select().from(paymentAttempts).where(eq(paymentAttempts.status, "CHECKOUT_FAILED"))).length).toBe(1);
    expect((await t.db.select().from(paymentAttempts).where(eq(paymentAttempts.status, "REJECTED"))).length).toBe(1);

    const res = await dashboard(`?day=${DAY}`);
    expect(res.status).toBe(200);
    const expected = await recompute(DAY);
    expect(res.body.day).toBe(DAY);
    expect(res.body.sales).toEqual(expected.sales);
    expect(res.body.methods).toEqual(expected.methods);
    expect(res.body.topByUnits).toEqual(expected.topByUnits);
    expect(res.body.topByRevenue).toEqual(expected.topByRevenue);

    // The recount itself is pinned down, so a wrong recount cannot agree with a wrong panel.
    expect(res.body.sales.salesCount).toBe(4);
    expect(res.body.sales.voidedCount).toBe(1);
    expect(res.body.methods.map((m) => [m.method, m.salesCount])).toEqual([["CASH", 2], ["TEST_CARD", 1], ["TRANSFER", 1]]);
    expect(res.body.methods.reduce((sum, m) => sum + m.totalCents, 0)).toBe(res.body.sales.totalCents);
    expect(res.body.topByUnits.map((p) => p.name)).not.toContain("Copa Mix");
    expect(res.body.topByUnits.map((p) => p.name)).not.toContain("Copa Payaso");
    expect(res.body.topByUnits[0]).toMatchObject({ name: "Cono simple", units: 4 });
    expect(Number.isInteger(res.body.sales.totalCents)).toBe(true);

    // Each neighbouring day sees only its own millisecond.
    for (const [day, name, units] of [[PREV, "Copa Payaso", 7], [NEXT, "Copa Payaso", 9]] as const) {
      const other = await dashboard(`?day=${day}`);
      expect(other.body.sales).toEqual((await recompute(day)).sales);
      expect(other.body.methods).toEqual((await recompute(day)).methods);
      expect(other.body.sales.salesCount).toBe(1);
      expect(other.body.topByUnits).toEqual([expect.objectContaining({ name, units })]);
    }
  });

  it("an empty day shows zeros for every method and empty rankings", async () => {
    const res = await dashboard(`?day=${DAY}`);
    expect(res.body.sales).toEqual({ salesCount: 0, totalCents: 0, voidedCount: 0 });
    expect(res.body.methods).toEqual([
      { method: "CASH", salesCount: 0, totalCents: 0 },
      { method: "TEST_CARD", salesCount: 0, totalCents: 0 },
      { method: "TRANSFER", salesCount: 0, totalCents: 0 },
    ]);
    expect(res.body.topByUnits).toEqual([]);
    expect(res.body.topByRevenue).toEqual([]);
    expect(res.body.isToday).toBe(false);
  });

  it("without a day it shows today by the database clock, and a sale just made is in it", async () => {
    const sale = await sellAt(Date.now(), [["Copa Amor", 2]], "TRANSFER");
    const res = await dashboard();
    expect(res.body.isToday).toBe(true);
    expect(res.body.day).toBe(new Date(Date.now() - 5 * HOUR).toISOString().slice(0, 10));
    expect(res.body.sales.salesCount).toBe(1);
    const [row] = await t.db.select().from(sales).where(eq(sales.id, sale.saleId));
    expect(res.body.methods.find((m) => m.method === "TRANSFER")).toEqual({ method: "TRANSFER", salesCount: 1, totalCents: row.totalCents });
  });

  it("voiding a sale takes it out of the totals, the method and the rankings at once", async () => {
    await sellAt(ecuador(DAY, 9), [["Copa Tropical", 1]], "CASH");
    const second = await sellAt(ecuador(DAY, 11), [["Copa Rosinelda", 3]], "CARD_OK");
    const before = await dashboard(`?day=${DAY}`);
    expect(before.body.sales.salesCount).toBe(2);
    expect(before.body.methods.find((m) => m.method === "TEST_CARD")!.salesCount).toBe(1);

    await voidInvoice(second.invoice.id);
    const after = await dashboard(`?day=${DAY}`);
    expect(after.body.sales).toEqual((await recompute(DAY)).sales);
    expect(after.body.sales).toMatchObject({ salesCount: 1, voidedCount: 1 });
    expect(after.body.methods.find((m) => m.method === "TEST_CARD")).toEqual({ method: "TEST_CARD", salesCount: 0, totalCents: 0 });
    expect(after.body.topByUnits.map((p) => p.name)).toEqual(["Copa Tropical"]);
  });
});

describe("top products: deterministic order on ties", () => {
  it("equal units break by amount, equal units and amount break by product id; the ranking stops at 5", async () => {
    // Copa Tropical and Copa Amor: same price, same units → same amount: product id decides.
    await sellAt(ecuador(DAY, 9), [["Copa Amor", 1]], "CASH");
    await sellAt(ecuador(DAY, 9, 5), [["Copa Tropical", 1]], "CASH");
    // Cono simple ($1.25) and Cono doble ($2.00): 2 units each → amount decides.
    await sellAt(ecuador(DAY, 10), [["Cono simple", 2], ["Cono doble", 2]], "TRANSFER");
    // Copa Payaso and Copa Mix: one unit, lower amounts; seven products in total.
    await sellAt(ecuador(DAY, 11), [["Copa Payaso", 1], ["Copa Mix", 1], ["Copa Rosinelda", 1]], "CARD_OK");

    const res = await dashboard(`?day=${DAY}`);
    const expected = await recompute(DAY);
    expect(res.body.topByUnits).toEqual(expected.topByUnits);
    expect(res.body.topByRevenue).toEqual(expected.topByRevenue);
    expect(res.body.topByUnits).toHaveLength(5);

    const [amor, tropical] = [await productId("Copa Amor"), await productId("Copa Tropical")];
    const units = res.body.topByUnits.map((p) => p.name);
    expect(units.slice(0, 2)).toEqual(["Cono doble", "Cono simple"]);
    const tied = res.body.topByUnits.filter((p) => p.productId === amor || p.productId === tropical);
    expect(tied).toHaveLength(2);
    expect(tied[0].productId).toBeLessThan(tied[1].productId);
    expect(tied[0].revenueCents).toBe(tied[1].revenueCents);
    const revenue = res.body.topByRevenue.map((p) => p.name);
    expect(revenue[0]).toBe("Copa Rosinelda");

    // Same answer on every read.
    for (let i = 0; i < 3; i++) expect((await dashboard(`?day=${DAY}`)).body.topByUnits).toEqual(res.body.topByUnits);
  });

  it("a product renamed during the day keeps one row, named by its newest snapshot", async () => {
    await sellAt(ecuador(DAY, 9), [["Copa Amor", 1]], "CASH");
    const id = await productId("Copa Amor");
    await t.db.update(products).set({ name: "Copa Amor Especial", version: sql`${products.version} + 1` }).where(eq(products.id, id));
    await sellAt(ecuador(DAY, 10), [["Copa Amor Especial", 2]], "CASH");
    const res = await dashboard(`?day=${DAY}`);
    expect(res.body.topByUnits).toEqual([expect.objectContaining({ productId: id, name: "Copa Amor Especial", units: 3 })]);
  });
});

describe("low stock on the panel (phase 3 alert reused)", () => {
  it("lists exactly the active supplies at or below their minimum, as the inventory alert does", async () => {
    const before = await dashboard();
    expect(before.body.lowStock).toEqual(JSON.parse(JSON.stringify(await state.app!.inventory.lowStock())));
    const [first] = await t.db.select().from(supplies).where(eq(supplies.active, true)).orderBy(asc(supplies.id));
    await t.db.update(supplies).set({ minStock: first.stockQty }).where(eq(supplies.id, first.id)); // at the minimum: alert
    const res = await dashboard();
    expect(res.body.lowStock.map((s) => s.id)).toContain(first.id);
    expect(res.body.lowStock).toEqual(JSON.parse(JSON.stringify(await state.app!.inventory.lowStock())));
    await t.db.update(supplies).set({ minStock: first.stockQty - 1 }).where(eq(supplies.id, first.id)); // one above: no alert
    expect((await dashboard()).body.lowStock.map((s) => s.id)).not.toContain(first.id);
  });
});

describe("«Cerrar como interrumpida» (T8, D-028)", () => {
  it("lists only expired PROCESSING operations and closes one: generation + 1, FAILED/INTERRUPTED, no sale, never re-run", async () => {
    const stale = await stuckOperation({ expired: true });
    const live = await stuckOperation({ expired: false });
    const listed: StaleOperation[] = await state.app!.dashboard.staleOperations();
    expect(listed.map((o) => o.id)).toEqual([stale]);
    expect(listed[0]).toMatchObject({ generation: 1, lastAttempt: { method: "CASH", status: "PENDING" } });

    const sales0 = await saleCount();
    const res = await interrupt(stale);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ operationId: stale, state: "FAILED", code: "INTERRUPTED", generation: 2 });
    expect(res.body.message).not.toMatch(/reembolso|reverso/i);

    const op = await operation(stale);
    expect(op).toMatchObject({ state: "FAILED", generation: 2, resultStatus: 409, saleId: null });
    expect(JSON.parse(op.resultBody!).error.code).toBe("INTERRUPTED");
    const attempts = await attemptsOf(stale);
    expect(attempts).toHaveLength(1);
    expect(attempts[0]).toMatchObject({ status: "CHECKOUT_FAILED", failureCode: "INTERRUPTED", operationGeneration: 1, saleId: null });
    expect(await saleCount()).toBe(sales0);
    expect((await state.app!.dashboard.staleOperations()).map((o) => o.id)).toEqual([]);

    // Closing again changes nothing.
    const again = await interrupt(stale);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("OPERATION_ALREADY_CLOSED");
    expect(await operation(stale)).toEqual(op);

    // The live one was never touched.
    expect(await operation(live)).toMatchObject({ state: "PROCESSING", generation: 1 });
  });

  it("a live lease cannot be closed: 409 LEASE_ACTIVE, generation and attempt unchanged", async () => {
    const live = await stuckOperation({ expired: false });
    const before = { op: await operation(live), attempts: await attemptsOf(live) };
    const res = await interrupt(live);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("LEASE_ACTIVE");
    expect(await operation(live)).toEqual(before.op);
    expect(await attemptsOf(live)).toEqual(before.attempts);
  });

  it("the cashier gets 403 and anonymous 401, with nothing written; unknown ids are 404; finished ones 409", async () => {
    const stale = await stuckOperation({ expired: true });
    const before = { op: await operation(stale), attempts: await attemptsOf(stale) };
    expect((await interrupt(stale, "cashier")).status).toBe(403);
    expect((await interrupt(stale, "anon")).status).toBe(401);
    expect(await operation(stale)).toEqual(before.op);
    expect(await attemptsOf(stale)).toEqual(before.attempts);

    expect((await interrupt(999_999)).status).toBe(404);
    expect((await interrupt("abc")).status).toBe(404);

    const sold = await checkout(await order([["Copa Tropical", 1]], "CASH"));
    const completed = await interrupt(sold.body.operationId);
    expect(completed.status).toBe(409);
    expect(completed.body.error.code).toBe("OPERATION_ALREADY_CLOSED");
    const [op] = await t.db.select().from(checkoutOperations).where(and(eq(checkoutOperations.id, sold.body.operationId), eq(checkoutOperations.state, "COMPLETED")));
    expect(op.generation).toBe(1);
  });
});

describe("kitchen screen (D-047)", () => {
  /** PATCH /api/kitchen/:saleId as `as`. */
  async function advance(saleId: number, status: string, as: As = "cashier") {
    state.token = as === "anon" ? undefined : tokens[as];
    const res = await kitchenRoute.PATCH(
      new Request(`http://localhost/api/kitchen/${saleId}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ status }) }),
      { params: Promise.resolve({ saleId: String(saleId) }) },
    );
    return { status: res.status, body: (await res.json()) as ErrorBody };
  }
  const kitchenStatus = async (saleId: number) => (await t.db.select({ s: sales.kitchenStatus }).from(sales).where(eq(sales.id, saleId)))[0].s;

  it("a new sale is born PREPARING and moves to READY then DELIVERED; a repeated or stale tap is 409", async () => {
    const res = await checkout(await order([["Copa Amor", 1]], "CASH"));
    expect(res.status).toBe(201);
    const id = res.body.saleId;
    expect(await kitchenStatus(id)).toBe("PREPARING");
    expect((await state.app!.kitchen.today()).find((o) => o.saleId === id)).toMatchObject({ status: "PREPARING", invoiceNumber: res.body.invoice.number, items: [{ name: "Copa Amor", quantity: 1 }] });

    // Two simultaneous taps from two screens: exactly one wins, the other is 409, and no step is skipped.
    const [a, b] = await Promise.all([advance(id, "READY"), advance(id, "READY", "admin")]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(await kitchenStatus(id)).toBe("READY");
    expect((await advance(id, "READY")).status).toBe(409);
    expect((await advance(id, "DELIVERED")).status).toBe(200);
    expect(await kitchenStatus(id)).toBe("DELIVERED");
    expect((await advance(id, "DELIVERED")).status).toBe(409);
    expect((await advance(id, "PREPARING")).status).toBe(409);
    expect((await advance(id, "READY", "anon")).status).toBe(401);
  });

  it("skipping a step is 422; sales from before 0010 default to DELIVERED", async () => {
    const res = await checkout(await order([["Copa Amor", 1]], "CASH"));
    expect((await advance(res.body.saleId, "DELIVERED")).status).toBe(422);
    expect(await kitchenStatus(res.body.saleId)).toBe("PREPARING");
    const [row] = await t.db.all<{ dflt: string }>(sql`SELECT dflt_value AS dflt FROM pragma_table_info('sales') WHERE name = 'kitchen_status'`);
    expect(row.dflt).toBe("'DELIVERED'");
  });

  it("a voided sale leaves the kitchen list and cannot be advanced", async () => {
    const kept = await checkout(await order([["Copa Amor", 1]], "CASH"));
    const voided = await checkout(await order([["Copa Frisky", 1]], "CASH"));
    await voidInvoice(voided.body.invoice.id);
    const ids = (await state.app!.kitchen.today()).map((o) => o.saleId);
    expect(ids).toContain(kept.body.saleId);
    expect(ids).not.toContain(voided.body.saleId);
    expect((await advance(voided.body.saleId, "READY")).status).toBe(404);
  });
});
