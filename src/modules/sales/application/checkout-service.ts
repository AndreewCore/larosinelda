import { createHash } from "node:crypto";
import { consumeRecipe, InsufficientStockError } from "@/modules/inventory/application/consume-recipe";
import type { InventoryLedger, InventoryRepository } from "@/modules/inventory/application/ports";
import { explodeRecipe, findShortages, type Consumption, type Shortage } from "@/modules/inventory/domain/stock";
import { LEASE_MS, PRE_TX_BUDGET_MS } from "@/modules/sales/application/limits";
import type { CatalogProduct, CheckoutFailureCode, CheckoutStore, OperationRow } from "@/modules/sales/application/ports";
import { isLeaseExpired } from "@/modules/sales/domain/lease";
import { formatInvoiceNumber } from "@/modules/sales/domain/invoice-number";
import { checkoutFingerprint, normalizeCheckout, OrderLineError, type CheckoutRequest, type NormalizedCheckout } from "@/modules/sales/domain/normalize";
import { METHOD_LABEL, simulatePayment, TEST_CARDS, type DeclineCode, type PaymentInput } from "@/modules/sales/domain/payment";
import { DiscountTooLargeError, quoteOrder, type Quote } from "@/modules/sales/domain/pricing";
import { isTerminal } from "@/modules/sales/domain/state-machines";
import type { Db, DbExecutor, Tx } from "@/shared/db/client";
import { expectOneRow, LeaseLostError, UnexpectedRowCountError } from "@/shared/db/guards";
import type { UnitOfWork } from "@/shared/db/uow";
import { ConflictError, UnprocessableError } from "@/shared/errors";

/** The approved sale as the POS shows it (and as it is replayed). */
export type ApprovedBody = {
  status: "APPROVED";
  operationId: number;
  saleId: number;
  invoice: { id: number; number: string; customerName: string | null };
  payment: {
    method: PaymentInput["method"];
    label: string;
    /** Always true: the approval is the simulator's decision, never a charge (T13). */
    simulated: true;
    tenderedCents: number | null;
    changeCents: number | null;
    testCardId: string | null;
    transferReference: string | null;
  };
  totals: Pick<Quote, "subtotalCents" | "discountCents" | "ivaCents" | "ivaRateBp" | "totalCents">;
  lines: { productId: number; name: string; quantity: number; unitPriceCents: number; lineTotalCents: number }[];
};

export type CheckoutErrorBody = {
  error: {
    code: string;
    message: string;
    declineCode?: DeclineCode;
    shortages?: (Shortage & { name: string; unit: string })[];
    quote?: Pick<Quote, "subtotalCents" | "discountCents" | "ivaCents" | "ivaRateBp" | "totalCents">;
  };
};

/** What the route sends back: status, JSON body and whether it is a replay of a stored result. */
export type CheckoutResponse = {
  status: number;
  body: ApprovedBody | CheckoutErrorBody;
  replayed: boolean;
  retryAfterS?: number;
};

/** The catalog or the IVA moved between the quote and the transaction (T9). */
export class CatalogChangedError extends ConflictError {
  constructor() {
    super("CATALOG_CHANGED", "El catálogo o el IVA cambiaron mientras se cobraba. Revisa el carrito y vuelve a cobrar.");
  }
}

/** Points where tests inject a failure inside the sale transaction (R2). */
export type CheckoutStep = "afterSaleItems" | "afterLedger" | "afterInvoice";

export type CheckoutServiceDeps = {
  db: Db;
  uow: UnitOfWork;
  store: (executor: DbExecutor) => CheckoutStore;
  inventory: (executor: DbExecutor) => InventoryRepository;
  ledger: (tx: Tx) => InventoryLedger;
  clock: { now(): number };
  /** Test hook: runs inside the transaction at each step; a throw rolls everything back. */
  onStep?: (step: CheckoutStep) => void | Promise<void>;
};

const FAILURE_MESSAGES: Record<string, string> = {
  INSUFFICIENT_STOCK: "No hay stock suficiente para esta venta. No se registró ninguna venta.",
  PRICE_CHANGED: "Los precios o el IVA cambiaron. Revisa el nuevo total antes de cobrar.",
  CATALOG_CHANGED: "El catálogo o el IVA cambiaron mientras se cobraba. Revisa el carrito y vuelve a cobrar.",
  PRODUCT_UNAVAILABLE: "Uno o más productos ya no están disponibles.",
  DISCOUNT_EXCEEDS_SUBTOTAL: "El descuento no puede superar el subtotal.",
  INTERRUPTED: "El cobro anterior se interrumpió antes de confirmarse. No se registró ninguna venta ni se realizó ningún cobro.",
  DB_ERROR: "La autorización simulada no se convirtió en venta; no se realizó ningún cobro. Intenta de nuevo.",
  TIME_BUDGET_EXCEEDED: "El cobro tardó demasiado y se canceló; no se realizó ningún cobro. Intenta de nuevo.",
};

const DECLINE_MESSAGES: Record<DeclineCode, string> = {
  INSUFFICIENT_FUNDS: "Tarjeta demo rechazada: fondos insuficientes. No se registró ninguna venta.",
  CARD_BLOCKED: "Tarjeta demo rechazada: tarjeta bloqueada. No se registró ninguna venta.",
};

/** A failure that ends the operation, with the HTTP status replayed for the same key. */
class CheckoutFailure extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    readonly attemptCode: CheckoutFailureCode | null,
    readonly extra: Partial<CheckoutErrorBody["error"]> = {},
  ) {
    super(code);
  }
}

type Priced = { quote: Quote; products: Map<number, CatalogProduct>; settingsVersion: number };

/**
 * Transactional, idempotent checkout (M2, M3, R2, R3, T4–T9, T12–T14),
 * following ARCHITECTURE §5–§8 and D-027: claim the key, quote outside the
 * transaction, record a PENDING attempt, simulate the payment, and only on
 * approval write the sale, its lines, the stock and the invoice in one
 * BEGIN IMMEDIATE transaction fenced by the operation's generation.
 */
export class CheckoutService {
  constructor(private readonly deps: CheckoutServiceDeps) {}

  /** SHA-256 of the normalised request: what makes a repeated key "the same request". */
  static requestHash(normalized: NormalizedCheckout): string {
    return createHash("sha256").update(checkoutFingerprint(normalized)).digest("hex");
  }

  /** Runs (or replays) the checkout identified by `idempotencyKey`. */
  async checkout(input: { idempotencyKey: string; request: CheckoutRequest; cashierId: number; startedAtMs?: number }): Promise<CheckoutResponse> {
    const startedAt = input.startedAtMs ?? this.deps.clock.now();
    let normalized: NormalizedCheckout;
    try {
      normalized = normalizeCheckout(input.request, input.cashierId);
    } catch (error) {
      if (error instanceof OrderLineError) throw new UnprocessableError("LINE_QUANTITY_EXCEEDED", "Máximo 99 unidades de un mismo producto por venta.");
      throw error;
    }
    const requestHash = CheckoutService.requestHash(normalized);
    const store = this.deps.store(this.deps.db);

    const claimed = await store.claim({ idempotencyKey: input.idempotencyKey, requestHash, cashierId: input.cashierId, leaseMs: LEASE_MS });
    if (!claimed) {
      const existing = await store.findOperationByKey(input.idempotencyKey);
      if (!existing) throw new Error("checkout operation vanished after a key conflict");
      if (existing.requestHash !== requestHash) {
        throw new UnprocessableError("IDEMPOTENCY_KEY_REUSED", "Esta clave de cobro ya se usó con otro pedido. Inicia un cobro nuevo.");
      }
      return this.resolveExisting(existing);
    }
    return this.run(claimed.id, claimed.generation, normalized, startedAt);
  }

  /**
   * Closes an operation whose lease expired as FAILED/INTERRUPTED, never
   * re-executing it (T8). Returns its terminal result, or the current one if
   * it is still owned or already finished.
   */
  async recover(operationId: number): Promise<CheckoutResponse> {
    const store = this.deps.store(this.deps.db);
    const op = await store.findOperation(operationId);
    if (!op) throw new UnprocessableError("OPERATION_NOT_FOUND", "La operación no existe.");
    return this.resolveExisting(op);
  }

  /** The answer for a key that already has an operation: replay, wait, or recover. */
  private async resolveExisting(op: OperationRow): Promise<CheckoutResponse> {
    if (isTerminal(op.state)) return replay(op);
    const store = this.deps.store(this.deps.db);
    const now = await store.now();
    if (!isLeaseExpired(op.leaseExpiresAtMs, now)) return inProgress(op.leaseExpiresAtMs - now);

    const generation = await store.takeOver(op.id, op.generation, LEASE_MS);
    if (generation === null) return this.current(op.id);
    await this.deps.uow.write(async (tx) => {
      const s = this.deps.store(tx);
      const sale = await s.findSaleByOperation(op.id);
      if (sale) {
        // Defensive: a sale and its COMPLETED operation commit together, so this should not happen.
        const body = { status: "APPROVED", operationId: op.id, saleId: sale.saleId, invoice: { id: sale.invoiceId, number: sale.invoiceNumber, customerName: null } };
        expectOneRow({ rowsAffected: await s.finishOperation(op.id, generation, { state: "COMPLETED", status: 201, body: JSON.stringify(body), saleId: sale.saleId }) }, "recover completed");
        return;
      }
      await s.interruptStaleAttempts(op.id, generation);
      const body = errorBody("INTERRUPTED");
      expectOneRow({ rowsAffected: await s.finishOperation(op.id, generation, { state: "FAILED", status: 409, body: JSON.stringify(body) }) }, "recover interrupted");
    });
    return this.current(op.id);
  }

  /** The stored result of an operation as it is now (terminal → replay; otherwise in progress). */
  private async current(operationId: number): Promise<CheckoutResponse> {
    const store = this.deps.store(this.deps.db);
    const op = await store.findOperation(operationId);
    if (!op) throw new Error(`checkout operation ${operationId} not found`);
    if (isTerminal(op.state)) return replay(op);
    return inProgress(Math.max(0, op.leaseExpiresAtMs - (await store.now())));
  }

  /** Steps 3–8 of ARCHITECTURE §5 for an operation this request owns at `generation`. */
  private async run(operationId: number, generation: number, order: NormalizedCheckout, startedAt: number): Promise<CheckoutResponse> {
    const store = this.deps.store(this.deps.db);

    // 3. Quote outside the transaction: cheap rejections never take the write lock.
    let priced: Priced;
    try {
      priced = await this.price(this.deps.db, order);
      if (priced.quote.totalCents !== order.expectedTotalCents) {
        throw new CheckoutFailure("PRICE_CHANGED", 409, null, { quote: totalsOf(priced.quote) });
      }
      const shortages = await this.shortages(this.deps.db, order);
      if (shortages.length > 0) throw new CheckoutFailure("INSUFFICIENT_STOCK", 409, null, { shortages });
    } catch (error) {
      if (!(error instanceof CheckoutFailure)) throw error;
      return this.finishFailed(operationId, generation, null, error);
    }

    // 4. PENDING attempt, inserted only while this request still owns the operation (T4, T5).
    const { quote } = priced;
    const payment = order.payment;
    const attemptId = await store.insertPendingAttempt({
      operationId,
      generation,
      method: payment.method,
      amountCents: quote.totalCents,
      tenderedCents: payment.method === "CASH" ? payment.tenderedCents : null,
      changeCents: payment.method === "CASH" ? payment.tenderedCents - quote.totalCents : null,
      testCardId: payment.method === "TEST_CARD" ? payment.testCardId : null,
      transferReference: payment.method === "TRANSFER" ? payment.reference : null,
    });
    if (attemptId === null) return this.current(operationId);

    // 5. Simulated decision (pure). 6. Declined: the attempt stays, nothing else is written (R3).
    const decision = simulatePayment(payment, quote.totalCents);
    if (decision.decision === "DECLINED") {
      const body: CheckoutErrorBody = { error: { code: "PAYMENT_DECLINED", message: DECLINE_MESSAGES[decision.declineCode], declineCode: decision.declineCode } };
      try {
        await this.deps.uow.write(async (tx) => {
          const s = this.deps.store(tx);
          expectOneRow({ rowsAffected: await s.settleAttempt(attemptId, generation, { status: "REJECTED", declineCode: decision.declineCode }) }, "attempt rejected");
          if ((await s.finishOperation(operationId, generation, { state: "REJECTED", status: 402, body: JSON.stringify(body) })) !== 1) throw new LeaseLostError(operationId);
        });
      } catch (error) {
        if (!(error instanceof LeaseLostError) && !isRowCount(error)) throw error;
        return this.current(operationId);
      }
      return { status: 402, body, replayed: false };
    }

    // 7. Approved: the whole sale in one transaction, unless the time budget is spent.
    if (this.deps.clock.now() - startedAt > PRE_TX_BUDGET_MS) {
      return this.finishFailed(operationId, generation, attemptId, new CheckoutFailure("TIME_BUDGET_EXCEEDED", 503, "TIME_BUDGET_EXCEEDED"));
    }
    try {
      const body = await this.deps.uow.write((tx) => this.writeSale(tx, operationId, generation, attemptId, order, priced), {
        // Ambiguous COMMIT: the sale either exists (with its COMPLETED operation) or it does not. Never re-run.
        verifyCommitted: async () => {
          const op = await store.findOperation(operationId);
          return op?.state === "COMPLETED" && op.resultBody ? (JSON.parse(op.resultBody) as ApprovedBody) : undefined;
        },
      });
      return { status: 201, body, replayed: false };
    } catch (error) {
      if (error instanceof LeaseLostError) return this.current(operationId);
      // 8. Rolled back: record why, guarded by the generation.
      const failure =
        error instanceof InsufficientStockError
          ? new CheckoutFailure("INSUFFICIENT_STOCK", 409, "INSUFFICIENT_STOCK", { shortages: await this.named(error.shortages) })
          : error instanceof CatalogChangedError
            ? new CheckoutFailure("CATALOG_CHANGED", 409, "CATALOG_CHANGED")
            : new CheckoutFailure("DB_ERROR", 503, "DB_ERROR");
      if (failure.code === "DB_ERROR") console.error("[checkout] transaction failed", error);
      return this.finishFailed(operationId, generation, attemptId, failure);
    }
  }

  /** Steps 7a–7i: everything a sale is, or nothing (R2). */
  private async writeSale(tx: Tx, operationId: number, generation: number, attemptId: number, order: NormalizedCheckout, quoted: Priced): Promise<ApprovedBody> {
    const s = this.deps.store(tx);
    // a. Fence: with the write lock held, nobody can take the operation over until COMMIT.
    if ((await s.fence(operationId, generation)) !== 1) throw new LeaseLostError(operationId);

    // b–d. Re-read and re-price with what the transaction sees (T9).
    const fresh = await this.price(tx, order);
    const changed =
      fresh.settingsVersion !== quoted.settingsVersion ||
      [...quoted.products.values()].some((p) => fresh.products.get(p.id)?.version !== p.version);
    if (changed) throw new CatalogChangedError();
    const quote = fresh.quote;
    if (quote.totalCents !== quoted.quote.totalCents) throw new CatalogChangedError();

    // e. Sale and lines with snapshots (T12).
    const customerId = order.customer.type === "IDENTIFIED" ? await s.upsertCustomer(order.customer) : null;
    const saleId = await s.insertSale({
      operationId,
      cashierId: order.cashierId,
      customerId,
      discountType: order.discount.type,
      discountValue: order.discount.type === "PERCENT" ? order.discount.bp : order.discount.type === "AMOUNT" ? order.discount.cents : 0,
      subtotalCents: quote.subtotalCents,
      discountCents: quote.discountCents,
      ivaCents: quote.ivaCents,
      totalCents: quote.totalCents,
      ivaRateBp: quote.ivaRateBp,
      settingsVersion: fresh.settingsVersion,
    });
    const items: { line: Quote["lines"][number]; product: CatalogProduct; saleItemId: number }[] = [];
    for (const line of quote.lines) {
      const product = fresh.products.get(line.productId)!;
      const saleItemId = await s.insertSaleItem(saleId, {
        productId: product.id,
        productName: product.name,
        categoryName: product.categoryName,
        productVersion: product.version,
        unitPriceCents: line.unitPriceCents,
        quantity: line.quantity,
        lineSubtotalCents: line.lineSubtotalCents,
        lineDiscountCents: line.lineDiscountCents,
        lineTotalCents: line.lineTotalCents,
      });
      items.push({ line, product, saleItemId });
    }
    await this.deps.onStep?.("afterSaleItems");

    // f. Stock through the ledger only (D-012): a shortage rolls back the whole sale.
    const repo = this.deps.inventory(tx);
    const ledger = this.deps.ledger(tx);
    for (const { line, saleItemId } of items) {
      await consumeRecipe(repo, ledger, { productId: line.productId, quantity: line.quantity, saleId, saleItemId, userId: order.cashierId });
    }
    await this.deps.onStep?.("afterLedger");

    // g. Invoice number from the single-row sequence, inside the same transaction.
    const seq = await s.nextInvoiceValue();
    const number = formatInvoiceNumber(seq.establishment, seq.emissionPoint, seq.value);
    const invoiceId = await s.insertInvoice({
      number,
      sequenceValue: seq.value,
      saleId,
      customer: order.customer,
      subtotalCents: quote.subtotalCents,
      discountCents: quote.discountCents,
      ivaCents: quote.ivaCents,
      totalCents: quote.totalCents,
      ivaRateBp: quote.ivaRateBp,
      paymentMethod: order.payment.method,
    });
    await this.deps.onStep?.("afterInvoice");

    // h–i. Attempt APPROVED and operation COMPLETED (second fence).
    expectOneRow({ rowsAffected: await s.settleAttempt(attemptId, generation, { status: "APPROVED", saleId }) }, "attempt approved");
    const payment = order.payment;
    const body: ApprovedBody = {
      status: "APPROVED",
      operationId,
      saleId,
      invoice: { id: invoiceId, number, customerName: order.customer.type === "IDENTIFIED" ? order.customer.name : null },
      payment: {
        method: payment.method,
        label: payment.method === "TEST_CARD" ? TEST_CARDS[payment.testCardId].label : METHOD_LABEL[payment.method],
        simulated: true,
        tenderedCents: payment.method === "CASH" ? payment.tenderedCents : null,
        changeCents: payment.method === "CASH" ? payment.tenderedCents - quote.totalCents : null,
        testCardId: payment.method === "TEST_CARD" ? payment.testCardId : null,
        transferReference: payment.method === "TRANSFER" ? payment.reference : null,
      },
      totals: totalsOf(quote),
      lines: items.map(({ line, product }) => ({
        productId: product.id,
        name: product.name,
        quantity: line.quantity,
        unitPriceCents: line.unitPriceCents,
        lineTotalCents: line.lineTotalCents,
      })),
    };
    if ((await s.finishOperation(operationId, generation, { state: "COMPLETED", status: 201, body: JSON.stringify(body), saleId })) !== 1) {
      throw new LeaseLostError(operationId);
    }
    return body;
  }

  /** Short transaction that ends the operation (and its PENDING attempt) as FAILED, guarded by the generation. */
  private async finishFailed(operationId: number, generation: number, attemptId: number | null, failure: CheckoutFailure): Promise<CheckoutResponse> {
    const body = errorBody(failure.code, failure.extra);
    try {
      await this.deps.uow.write(async (tx) => {
        const s = this.deps.store(tx);
        if (attemptId !== null && failure.attemptCode) {
          expectOneRow({ rowsAffected: await s.settleAttempt(attemptId, generation, { status: "CHECKOUT_FAILED", failureCode: failure.attemptCode }) }, "attempt failed");
        }
        if ((await s.finishOperation(operationId, generation, { state: "FAILED", status: failure.status, body: JSON.stringify(body) })) !== 1) {
          throw new LeaseLostError(operationId);
        }
      });
    } catch (error) {
      // Someone else recovered the operation: its result is the answer, and we write nothing.
      if (error instanceof LeaseLostError || isRowCount(error)) return this.current(operationId);
      throw error;
    }
    return { status: failure.status, body, replayed: false };
  }

  /** Quote with the catalog and IVA as `executor` sees them. Unknown or inactive products end the operation. */
  private async price(executor: DbExecutor, order: NormalizedCheckout): Promise<Priced> {
    const s = this.deps.store(executor);
    const settings = await s.readSettings();
    const list = await s.readProducts(order.lines.map((l) => l.productId));
    const products = new Map(list.map((p) => [p.id, p]));
    if (order.lines.some((l) => !products.get(l.productId)?.active)) {
      if (executor !== this.deps.db) throw new CatalogChangedError();
      throw new CheckoutFailure("PRODUCT_UNAVAILABLE", 409, null);
    }
    try {
      const quote = quoteOrder(
        order.lines.map((l) => ({ productId: l.productId, quantity: l.quantity, unitPriceCents: products.get(l.productId)!.priceCents })),
        order.discount,
        settings.ivaRateBp,
      );
      return { quote, products, settingsVersion: settings.version };
    } catch (error) {
      if (error instanceof DiscountTooLargeError) throw new CheckoutFailure("DISCOUNT_EXCEEDS_SUBTOTAL", 422, null);
      throw error;
    }
  }

  /** Every supply the whole order lacks, adding up what all lines need (StockService). */
  private async shortages(executor: DbExecutor, order: NormalizedCheckout) {
    const repo = this.deps.inventory(executor);
    const needed = new Map<number, number>();
    for (const line of order.lines) {
      const recipe = await repo.getRecipe(line.productId);
      if (recipe.length === 0) continue;
      for (const c of explodeRecipe(recipe, line.quantity)) needed.set(c.supplyId, (needed.get(c.supplyId) ?? 0) + c.quantity);
    }
    const consumptions: Consumption[] = [...needed].map(([supplyId, quantity]) => ({ supplyId, quantity }));
    const supplies = await repo.findSupplies(consumptions.map((c) => c.supplyId));
    return this.named(findShortages(consumptions, new Map(supplies.map((s) => [s.id, s.stockQty]))));
  }

  /** Shortages with the supply name and unit, so the POS can say what is missing. */
  private async named(shortages: readonly Shortage[]) {
    if (shortages.length === 0) return [];
    const supplies = await this.deps.inventory(this.deps.db).findSupplies(shortages.map((s) => s.supplyId));
    const byId = new Map(supplies.map((s) => [s.id, s]));
    return shortages.map((s) => ({ ...s, name: byId.get(s.supplyId)?.name ?? `Insumo ${s.supplyId}`, unit: byId.get(s.supplyId)?.unit ?? "" }));
  }
}

/** The quote's totals, without the per-line breakdown. */
function totalsOf(q: Quote) {
  return { subtotalCents: q.subtotalCents, discountCents: q.discountCents, ivaCents: q.ivaCents, ivaRateBp: q.ivaRateBp, totalCents: q.totalCents };
}

/** Uniform error body with the Spanish message for `code`. */
function errorBody(code: string, extra: Partial<CheckoutErrorBody["error"]> = {}): CheckoutErrorBody {
  return { error: { code, message: FAILURE_MESSAGES[code] ?? "No se pudo completar el cobro.", ...extra } };
}

/** The stored terminal result, exactly as it was first answered (T6). */
function replay(op: OperationRow): CheckoutResponse {
  return { status: op.resultStatus!, body: JSON.parse(op.resultBody!), replayed: true };
}

/** 409 IN_PROGRESS with how long to wait before resending the same key. */
function inProgress(msLeft: number): CheckoutResponse {
  return {
    status: 409,
    body: { error: { code: "IN_PROGRESS", message: "Este cobro aún se está procesando. Verificando…" } },
    replayed: false,
    retryAfterS: Math.max(1, Math.ceil(msLeft / 1000)),
  };
}

/** Whether `error` is a guarded write that touched the wrong number of rows. */
function isRowCount(error: unknown): boolean {
  return error instanceof UnexpectedRowCountError;
}
