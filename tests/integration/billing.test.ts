import { fileURLToPath } from "node:url";
import { and, asc, eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { inventoryMovements, invoiceSequence, invoices, paymentAttempts, products, recipeItems, sales, settings, supplies, users } from "@/db/schema";
import { fileSeedAssets, runSeed, seedConfigFromEnv } from "@/db/seed";
import type { InvoicePage, VoidResult, VoidStep } from "@/modules/billing/application/billing-service";
import type { InvoiceDetail } from "@/modules/billing/application/ports";
import { ScryptPasswordHasher } from "@/modules/auth/infrastructure/scrypt-password-hasher";
import { DrizzleInventoryLedger } from "@/modules/inventory/infrastructure/drizzle-inventory-ledger";
import type { ApprovedBody } from "@/modules/sales/application/checkout-service";
import type { CheckoutRequest } from "@/modules/sales/domain/normalize";
import { quoteOrder } from "@/modules/sales/domain/pricing";
import { createContainer, type Container } from "@/shared/container";
import { FakeImageStorage } from "@/shared/images/adapters";
import { assertLedgerConsistent, saleOutsOf } from "./helpers/ledger";
import { createTestDatabase, type TestDatabase } from "./helpers/test-db";

// The real invoice and checkout routes with only the DAL's cookie read and the
// container replaced (as in checkout.test.ts): guards, DTOs, services, the
// ledger and every database constraint and trigger are real.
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
const listRoute = await import("@/app/api/invoices/route");
const detailRoute = await import("@/app/api/invoices/[id]/route");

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

let t: TestDatabase;
let tokens: { admin: string; cashier: string };
let adminId: number;
let failAt: VoidStep | null;

beforeEach(async () => {
  t = await createTestDatabase();
  const images = new FakeImageStorage();
  failAt = null;
  state.app = createContainer(t, { hasher }, {
    images,
    billingHooks: {
      onStep: (step) => {
        if (step === failAt) throw new Error(`injected failure at ${step}`);
      },
    },
  });
  await runSeed(t, config, hasher, { images, assets });
  const login = (email: string, password: string) => state.app!.auth.login({ email, password }).then((r) => r.token);
  tokens = { admin: await login(config.admin.email, config.admin.password), cashier: await login(config.cashier.email, config.cashier.password) };
  adminId = (await t.db.select({ id: users.id }).from(users).where(eq(users.email, config.admin.email)))[0].id;
});
afterEach(async () => {
  await assertLedgerConsistent(t.db);
  state.token = undefined;
  t.close();
});

let keyCounter = 0;
const productByName = async (name: string) => (await t.db.select().from(products).where(eq(products.name, name)))[0];

/** Sells `quantity` × `name` through the real checkout route and returns the approved body. */
async function sell(name: string, quantity: number, method: "CASH" | "TRANSFER" = "CASH"): Promise<ApprovedBody> {
  const product = await productByName(name);
  const [s] = await t.db.select().from(settings);
  const lines = [{ productId: product.id, quantity }];
  const expectedTotalCents = quoteOrder([{ ...lines[0], unitPriceCents: product.priceCents }], { type: "NONE" }, s.ivaRateBp).totalCents;
  const payment = method === "CASH" ? { method, tenderedCents: expectedTotalCents } : { method, reference: "TRF10001" };
  const body: CheckoutRequest = { lines, payment, expectedTotalCents } as CheckoutRequest;
  state.token = tokens.cashier;
  const res = await checkoutRoute.POST(
    new Request("http://localhost/api/sales/checkout", {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": `bill-key-${++keyCounter}-${Date.now()}` },
      body: JSON.stringify(body),
    }),
    {} as never,
  );
  expect(res.status).toBe(201);
  return (await res.json()) as ApprovedBody;
}

/** POST /api/invoices/:id/void as `as` with `body` (a reason by default). */
async function voidInvoice(id: number | string, { as = "admin", body = { reason: "Cliente devolvió el pedido completo" } }: { as?: As; body?: unknown } = {}) {
  state.token = as === "anon" ? undefined : tokens[as];
  const res = await voidRoute.POST(
    new Request(`http://localhost/api/invoices/${id}/void`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    { params: Promise.resolve({ id: String(id) }) },
  );
  return { status: res.status, body: (await res.json()) as VoidResult & ErrorBody };
}

async function list(query = "", as: As = "admin") {
  state.token = as === "anon" ? undefined : tokens[as];
  const res = await listRoute.GET(new Request(`http://localhost/api/invoices${query}`), {} as never);
  return { status: res.status, body: (await res.json()) as InvoicePage & ErrorBody };
}

async function detail(id: number, as: As = "admin") {
  state.token = as === "anon" ? undefined : tokens[as];
  const res = await detailRoute.GET(new Request(`http://localhost/api/invoices/${id}`), { params: Promise.resolve({ id: String(id) }) });
  return { status: res.status, body: (await res.json()) as { invoice: InvoiceDetail } & ErrorBody };
}

/** Everything a failed or refused void must leave exactly as it was. */
async function snapshot() {
  return {
    invoices: await t.db.select().from(invoices).orderBy(asc(invoices.id)),
    sales: await t.db.select().from(sales).orderBy(asc(sales.id)),
    attempts: await t.db.select({ id: paymentAttempts.id, status: paymentAttempts.status }).from(paymentAttempts).orderBy(asc(paymentAttempts.id)),
    movements: (await t.db.select({ n: sql<number>`count(*)` }).from(inventoryMovements))[0].n,
    stock: await t.db.select({ id: supplies.id, q: supplies.stockQty, seq: supplies.lastMovementSeq }).from(supplies).orderBy(asc(supplies.id)),
  };
}

const stockMap = async () => new Map((await t.db.select({ id: supplies.id, q: supplies.stockQty }).from(supplies)).map((r) => [r.id, r.q]));
const voidReturnsOf = async (saleId: number) =>
  t.db.select().from(inventoryMovements).where(and(eq(inventoryMovements.saleId, saleId), eq(inventoryMovements.type, "VOID_RETURN"))).orderBy(asc(inventoryMovements.id));

describe("access (D-020: the cashier reads and prints, only the administrator voids)", () => {
  it("anonymous gets 401 everywhere; the cashier lists and reads but gets 403 on void, with nothing written", async () => {
    const sale = await sell("Copa Tropical", 1);
    expect((await voidInvoice(sale.invoice.id, { as: "anon" })).status).toBe(401);
    expect((await list("", "anon")).status).toBe(401);
    expect((await detail(sale.invoice.id, "anon")).status).toBe(401);

    const before = await snapshot();
    const denied = await voidInvoice(sale.invoice.id, { as: "cashier" });
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe("FORBIDDEN");
    expect(await snapshot()).toEqual(before);

    expect((await list("", "cashier")).status).toBe(200);
    expect((await detail(sale.invoice.id, "cashier")).status).toBe(200);
  });
});

describe("void validation (T3)", () => {
  it("the reason is required, 10–300 characters after trimming, in a strict body; unknown ids are 404", async () => {
    const sale = await sell("Copa Tropical", 1);
    const before = await snapshot();
    for (const body of [{}, { reason: "" }, { reason: "   corto   " }, { reason: "x".repeat(301) }, { reason: "Motivo suficientemente largo", extra: 1 }, { reason: 42 }]) {
      const res = await voidInvoice(sale.invoice.id, { body });
      expect(res.status, JSON.stringify(body)).toBe(422);
    }
    expect((await voidInvoice(999_999)).status).toBe(404);
    expect((await voidInvoice("abc")).status).toBe(404);
    expect(await snapshot()).toEqual(before);
  });
});

describe("void (M4, T10, T11, ARCHITECTURE §10)", () => {
  it("voids invoice and sale, returns each SALE_OUT with the recorded quantity even after the recipe changed, and keeps the attempt APPROVED", async () => {
    const copa = await productByName("Copa Tropical");
    const recipe = await t.db.select().from(recipeItems).where(eq(recipeItems.productId, copa.id));
    expect(recipe.length).toBeGreaterThan(1);
    const stockBefore = await stockMap();

    const sale = await sell("Copa Tropical", 2);
    const outs = await saleOutsOf(t.db, sale.saleId);
    expect(outs).toHaveLength(recipe.length);

    // After the sale: the recipe doubles every quantity and the product is renamed and repriced.
    const current = await state.app!.inventory.getRecipe(copa.id);
    await state.app!.inventory.replaceRecipe(copa.id, {
      expectedVersion: current.product.version,
      items: current.items.map((i) => ({ supplyId: i.supplyId, quantity: i.quantity * 2 })),
    });
    await t.db.update(products).set({ name: "Copa Tropical (nueva)", priceCents: copa.priceCents + 500 }).where(eq(products.id, copa.id));

    const res = await voidInvoice(sale.invoice.id, { body: { reason: "  Cliente   devolvió el pedido completo  " } });
    expect(res.status).toBe(200);
    expect(res.body.invoice).toEqual({ id: sale.invoice.id, number: sale.invoice.number, status: "VOIDED", voidReason: "Cliente devolvió el pedido completo" });
    expect(res.body.returnedMovements).toBe(outs.length);
    expect(res.body.message).not.toMatch(/reembolso|reverso/i);

    const [inv] = await t.db.select().from(invoices).where(eq(invoices.id, sale.invoice.id));
    expect(inv).toMatchObject({ status: "VOIDED", voidReason: "Cliente devolvió el pedido completo", voidedBy: adminId, number: sale.invoice.number });
    expect(inv.voidedAt).toBeGreaterThan(0);
    const [s] = await t.db.select().from(sales).where(eq(sales.id, sale.saleId));
    expect(s).toMatchObject({ status: "VOIDED", voidedBy: adminId });
    const [attempt] = await t.db.select().from(paymentAttempts).where(eq(paymentAttempts.saleId, sale.saleId));
    expect(attempt.status).toBe("APPROVED");

    const returns = await voidReturnsOf(sale.saleId);
    expect(returns).toHaveLength(outs.length);
    for (const out of outs) {
      const back = returns.find((r) => r.reversesMovementId === out.id)!;
      expect(back).toMatchObject({ supplyId: out.supplyId, quantity: out.quantity, direction: 1, saleItemId: out.saleItemId, userId: adminId });
      expect(back.reason).toBe(`Anulación de la factura ${sale.invoice.number}`);
    }
    expect(new Set(returns.map((r) => r.reversesMovementId)).size).toBe(returns.length);
    expect(await stockMap()).toEqual(stockBefore);

    // The detail is read from the snapshots, not from today's catalogue.
    const shown = (await detail(sale.invoice.id)).body.invoice;
    expect(shown.lines).toEqual([expect.objectContaining({ productName: "Copa Tropical", unitPriceCents: copa.priceCents, quantity: 2 })]);
    expect(shown.voided).toMatchObject({ reason: "Cliente devolvió el pedido completo", byName: expect.any(String) });
    expect(shown).toMatchObject({ status: "VOIDED", saleStatus: "VOIDED", paymentMethod: "CASH", customerName: "CONSUMIDOR FINAL", isFinalConsumer: true });
  });

  it("a second void is 409 INVOICE_ALREADY_VOIDED and creates no movement", async () => {
    const sale = await sell("Copa Tropical", 1);
    expect((await voidInvoice(sale.invoice.id)).status).toBe(200);
    const before = await snapshot();
    const again = await voidInvoice(sale.invoice.id, { body: { reason: "Otro intento de anulación" } });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("INVOICE_ALREADY_VOIDED");
    expect(again.body.error.message).toContain(sale.invoice.number);
    expect(await snapshot()).toEqual(before);
  });

  it("concurrent voids of the same invoice: exactly one wins, the rest are 409, one VOID_RETURN per SALE_OUT", async () => {
    const sale = await sell("Copa Tropical", 3);
    const outs = await saleOutsOf(t.db, sale.saleId);
    const results = await Promise.all(Array.from({ length: 5 }, (_, i) => voidInvoice(sale.invoice.id, { body: { reason: `Anulación concurrente número ${i}` } })));
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409, 409, 409]);
    const winner = results.find((r) => r.status === 200)!;
    const [inv] = await t.db.select().from(invoices).where(eq(invoices.id, sale.invoice.id));
    expect(inv.voidReason).toBe(winner.body.invoice.voidReason);
    expect(await voidReturnsOf(sale.saleId)).toHaveLength(outs.length);
  });

  it("a SALE_OUT cannot be reversed twice: a manual second VOID_RETURN fails on UNIQUE(reverses_movement_id)", async () => {
    const sale = await sell("Copa Tropical", 1);
    expect((await voidInvoice(sale.invoice.id)).status).toBe(200);
    const [out] = await saleOutsOf(t.db, sale.saleId);
    const before = await snapshot();
    const error = await state.app!.uow
      .write((tx) => new DrizzleInventoryLedger(tx).reverse({ saleOutId: out.id, userId: adminId, reason: "segunda" }))
      .then(() => null, (e: unknown) => e as Error & { cause?: Error });
    expect(String(error?.cause?.message ?? error?.message)).toMatch(/UNIQUE constraint failed: inventory_movements\.reverses_movement_id/);
    expect(await snapshot()).toEqual(before);
  });
});

describe("void rollback (R2 applied to voiding)", () => {
  for (const step of ["afterInvoiceVoided", "afterSaleVoided", "afterFirstReturn"] as const) {
    it(`a failure injected ${step} leaves no change at all; a later void succeeds`, async () => {
      const sale = await sell("Copa Tropical", 2);
      const before = await snapshot();
      failAt = step;
      const failed = await voidInvoice(sale.invoice.id);
      expect(failed.status).toBe(500);
      expect(failed.body.error.code).toBe("INTERNAL_ERROR");
      expect(await snapshot()).toEqual(before);

      failAt = null;
      expect((await voidInvoice(sale.invoice.id)).status).toBe(200);
    });
  }
});

describe("numbering after voids (M4)", () => {
  it("voiding never frees a number: sell, void, sell again → consecutive, unique, no gaps", async () => {
    const first = await sell("Copa Tropical", 1);
    const second = await sell("Copa Tropical", 1, "TRANSFER");
    expect((await voidInvoice(second.invoice.id)).status).toBe(200);
    const third = await sell("Copa Tropical", 1);
    const fourth = await sell("Copa Tropical", 1);

    const rows = await t.db.select({ number: invoices.number, seq: invoices.sequenceValue, status: invoices.status }).from(invoices).orderBy(asc(invoices.sequenceValue));
    expect(rows.map((r) => r.seq)).toEqual([1, 2, 3, 4]);
    expect(new Set(rows.map((r) => r.number)).size).toBe(4);
    expect(rows.map((r) => r.number)).toEqual([first, second, third, fourth].map((s) => s.invoice.number));
    expect(rows.map((r) => r.status)).toEqual(["ISSUED", "VOIDED", "ISSUED", "ISSUED"]);
    expect((await t.db.select().from(invoiceSequence))[0].lastValue).toBe(4);
  });
});

describe("invoice list and detail (M4: consult)", () => {
  it("filters by status, payment method, number and dates, and pages newest first", async () => {
    const sold: ApprovedBody[] = [];
    for (let i = 0; i < 22; i++) sold.push(await sell("Copa Tropical", 1, i % 2 === 0 ? "CASH" : "TRANSFER"));
    expect((await voidInvoice(sold[3].invoice.id)).status).toBe(200);

    const page1 = await list();
    expect(page1.status).toBe(200);
    expect(page1.body).toMatchObject({ total: 22, page: 1, pageSize: 20, pageCount: 2 });
    expect(page1.body.items[0].number).toBe(sold[21].invoice.number);
    expect((await list("?page=2")).body.items.map((i) => i.number)).toEqual([sold[1], sold[0]].map((s) => s.invoice.number));

    const voided = await list("?status=VOIDED");
    expect(voided.body.items.map((i) => i.number)).toEqual([sold[3].invoice.number]);
    expect((await list("?method=TRANSFER")).body.total).toBe(11);
    expect((await list("?status=ISSUED&method=CASH")).body.total).toBe(11);
    expect((await list(`?number=${sold[7].invoice.number}`)).body.items.map((i) => i.id)).toEqual([sold[7].invoice.id]);
    expect((await list("?number=8")).body.items.map((i) => i.id)).toEqual([sold[7].invoice.id]);

    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Guayaquil" }).format(new Date());
    expect((await list(`?from=${today}&to=${today}`)).body.total).toBe(22);
    expect((await list("?from=2020-01-01&to=2020-01-31")).body.total).toBe(0);

    for (const bad of ["?status=PAID", "?method=CHEQUE", "?number=abc", "?from=2026-02-31", "?from=2026-12-10&to=2026-12-01", "?page=0"]) {
      expect((await list(bad)).status, bad).toBe(422);
    }
  });

  it("detail shows identified customers, payment data and 404 for unknown ids", async () => {
    const product = await productByName("Copa Tropical");
    const [s] = await t.db.select().from(settings);
    const total = quoteOrder([{ productId: product.id, quantity: 1, unitPriceCents: product.priceCents }], { type: "NONE" }, s.ivaRateBp).totalCents;
    state.token = tokens.cashier;
    const res = await checkoutRoute.POST(
      new Request("http://localhost/api/sales/checkout", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": `bill-key-identified-${Date.now()}` },
        body: JSON.stringify({
          lines: [{ productId: product.id, quantity: 1 }],
          payment: { method: "CASH", tenderedCents: total + 1000 },
          expectedTotalCents: total,
          customer: { type: "IDENTIFIED", idType: "CEDULA", idNumber: "0912345678", name: "Cliente Ficticio" },
        }),
      }),
      {} as never,
    );
    expect(res.status).toBe(201);
    const sale = (await res.json()) as ApprovedBody;
    const shown = (await detail(sale.invoice.id, "cashier")).body.invoice;
    expect(shown).toMatchObject({ customerName: "Cliente Ficticio", isFinalConsumer: false, customerIdType: "CEDULA", customerIdNumber: "0912345678", voided: null });
    expect(shown.payment).toMatchObject({ tenderedCents: total + 1000, changeCents: 1000 });
    expect(shown.subtotalCents - shown.discountCents + shown.ivaCents).toBe(shown.totalCents);
    expect((await detail(999_999)).status).toBe(404);
  });
});
