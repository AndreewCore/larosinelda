import { fileURLToPath } from "node:url";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkoutOperations, invoices, products, settings, users } from "@/db/schema";
import { fileSeedAssets, runSeed, seedConfigFromEnv } from "@/db/seed";
import { ScryptPasswordHasher } from "@/modules/auth/infrastructure/scrypt-password-hasher";
import { DrizzleInventoryLedger } from "@/modules/inventory/infrastructure/drizzle-inventory-ledger";
import { DrizzleInventoryRepository } from "@/modules/inventory/infrastructure/drizzle-inventory-repository";
import type { CheckoutStore } from "@/modules/sales/application/ports";
import { CheckoutService, type ApprovedBody } from "@/modules/sales/application/checkout-service";
import { normalizeCheckout, type CheckoutRequest } from "@/modules/sales/domain/normalize";
import { quoteOrder } from "@/modules/sales/domain/pricing";
import { DrizzleCheckoutStore } from "@/modules/sales/infrastructure/drizzle-checkout-store";
import { createContainer, systemClock, type Container } from "@/shared/container";
import { FakeImageStorage } from "@/shared/images/adapters";
import { assertLedgerConsistent } from "./helpers/ledger";
import { createTestDatabase, type TestDatabase } from "./helpers/test-db";

// Phase 8 RBVA on the real stack: the lease boundary through CheckoutService
// with an injected database clock, and Ecuador's midnight through the real
// GET /api/invoices route (only the DAL's cookie read and the container are
// replaced, as in billing.test.ts).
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
const invoicesRoute = await import("@/app/api/invoices/route");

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
let keyCounter = 0;

beforeEach(async () => {
  t = await createTestDatabase();
  const images = new FakeImageStorage();
  state.app = createContainer(t, { hasher }, { images });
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

/** A cash sale of one «Copa Rosinelda», priced from the current catalogue and IVA. */
async function cashOrder(): Promise<CheckoutRequest> {
  const [s] = await t.db.select().from(settings);
  const [p] = await t.db.select().from(products).where(eq(products.name, "Copa Rosinelda"));
  const total = quoteOrder([{ productId: p.id, quantity: 1, unitPriceCents: p.priceCents }], { type: "NONE" }, s.ivaRateBp).totalCents;
  return { lines: [{ productId: p.id, quantity: 1 }], payment: { method: "CASH", tenderedCents: total }, expectedTotalCents: total } as CheckoutRequest;
}

describe("RBVA: lease expiry at the exact millisecond (T8), database clock injected", () => {
  /** Lease deadline written on the stuck operation; far in the past for the real database clock. */
  const LEASE = 1_000_000;

  /** A PROCESSING operation with a PENDING attempt whose request died, and its lease set to LEASE. */
  async function stuckOperation(body: CheckoutRequest) {
    const store = new DrizzleCheckoutStore(t.db);
    const key = `rbva-lease-${++keyCounter}-${Date.now()}`;
    const claimed = (await store.claim({ idempotencyKey: key, requestHash: CheckoutService.requestHash(normalizeCheckout(body, cashierId)), cashierId, leaseMs: 60_000 }))!;
    await store.insertPendingAttempt({ operationId: claimed.id, generation: 1, method: "CASH", amountCents: body.expectedTotalCents, tenderedCents: body.expectedTotalCents, changeCents: 0, testCardId: null, transferReference: null });
    await t.db.update(checkoutOperations).set({ leaseExpiresAtMs: LEASE }).where(eq(checkoutOperations.id, claimed.id));
    return claimed.id;
  }

  /** The service with the store's database clock pinned to `nowMs`; counts takeover attempts. */
  function serviceAt(nowMs: number) {
    const takeovers = { count: 0 };
    const service = new CheckoutService({
      db: t.db,
      uow: state.app!.uow,
      store: (executor) => {
        const real = new DrizzleCheckoutStore(executor);
        return new Proxy(real, {
          get(target, prop, receiver) {
            if (prop === "now") return async () => nowMs;
            if (prop === "takeOver") return (...args: Parameters<CheckoutStore["takeOver"]>) => (takeovers.count++, target.takeOver(...args));
            return Reflect.get(target, prop, receiver);
          },
        });
      },
      inventory: (executor) => new DrizzleInventoryRepository(executor),
      ledger: (tx) => new DrizzleInventoryLedger(tx),
      clock: systemClock,
    });
    return { service, takeovers };
  }

  it.each([
    [LEASE - 1, "1 ms before"],
    [LEASE, "the exact instant"],
  ])("now = %i (%s): still owned → 409 IN_PROGRESS, no takeover, operation untouched", async (now) => {
    const id = await stuckOperation(await cashOrder());
    const { service, takeovers } = serviceAt(now);
    const res = await service.recover(id);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ error: { code: "IN_PROGRESS" } });
    expect(takeovers.count).toBe(0);
    expect((await t.db.select().from(checkoutOperations).where(eq(checkoutOperations.id, id)))[0]).toMatchObject({ state: "PROCESSING", generation: 1 });
  });

  it("now = lease + 1 (1 ms after): taken over and closed as INTERRUPTED, never re-run", async () => {
    const id = await stuckOperation(await cashOrder());
    const { service, takeovers } = serviceAt(LEASE + 1);
    const res = await service.recover(id);
    expect(takeovers.count).toBe(1);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ error: { code: "INTERRUPTED" } });
    expect((await t.db.select().from(checkoutOperations).where(eq(checkoutOperations.id, id)))[0]).toMatchObject({ state: "FAILED", generation: 2 });
  });
});

describe("RBVA: Ecuador midnight in GET /api/invoices?from=&to=", () => {
  /** Epoch ms of Ecuador's local time (UTC−5, no DST), independent of the code under test. */
  const ecuador = (day: string, h = 0, m = 0, s = 0, ms = 0) => {
    const [y, mo, d] = day.split("-").map(Number);
    return Date.UTC(y, mo - 1, d, h + 5, m, s, ms);
  };

  /** Sells through the real route and moves the invoice to `atMs`. */
  async function invoiceAt(atMs: number): Promise<number> {
    state.token = tokens.cashier;
    const res = await checkoutRoute.POST(
      new Request("http://localhost/api/sales/checkout", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": `rbva-inv-${++keyCounter}-${Date.now()}` },
        body: JSON.stringify(await cashOrder()),
      }),
      {} as never,
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as ApprovedBody;
    await t.db.update(invoices).set({ issuedAt: atMs }).where(eq(invoices.id, body.invoice.id));
    return body.invoice.id;
  }

  /** Invoice ids the list returns for one Ecuador day. */
  async function listDay(day: string): Promise<number[]> {
    state.token = tokens.admin;
    const res = await invoicesRoute.GET(new Request(`http://localhost/api/invoices?from=${day}&to=${day}`), {} as never);
    expect(res.status).toBe(200);
    return ((await res.json()) as { items: { id: number }[] }).items.map((i) => i.id).sort((a, b) => a - b);
  }

  it("23:59:59.998/.999 belong to their day and 00:00:00.000/.001 to the next, in both filters", async () => {
    const DAY = "2026-12-10";
    const NEXT = "2026-12-11";
    const lastButOne = await invoiceAt(ecuador(DAY, 23, 59, 59, 998));
    const last = await invoiceAt(ecuador(DAY, 23, 59, 59, 999));
    const first = await invoiceAt(ecuador(NEXT));
    const second = await invoiceAt(ecuador(NEXT, 0, 0, 0, 1));
    const dayStart = await invoiceAt(ecuador(DAY)); // 00:00:00.000 of DAY itself
    const before = await invoiceAt(ecuador(DAY) - 1); // 23:59:59.999 of the day before

    expect(await listDay(DAY)).toEqual([lastButOne, last, dayStart].sort((a, b) => a - b));
    expect(await listDay(NEXT)).toEqual([first, second]);
    expect(await listDay("2026-12-09")).toEqual([before]);
  });
});
