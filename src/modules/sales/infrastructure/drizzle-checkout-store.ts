import { and, eq, inArray, lt, sql } from "drizzle-orm";
import {
  categories,
  checkoutOperations,
  customers,
  invoiceSequence,
  invoices,
  paymentAttempts,
  products,
  saleItems,
  sales,
  settings,
} from "@/db/schema";
import { DB_NOW_MS } from "@/db/schema/_columns";
import type {
  AttemptOutcome,
  CatalogProduct,
  CheckoutStore,
  InvoiceRecord,
  OperationRow,
  PendingAttempt,
  SaleItemRecord,
  SaleRecord,
} from "@/modules/sales/application/ports";
import type { CustomerInput } from "@/modules/sales/domain/normalize";
import type { DbExecutor } from "@/shared/db/client";

/** Printed name of an anonymous buyer on internal invoices. */
export const FINAL_CONSUMER_NAME = "CONSUMIDOR FINAL";

const operationColumns = {
  id: checkoutOperations.id,
  requestHash: checkoutOperations.requestHash,
  state: checkoutOperations.state,
  generation: checkoutOperations.generation,
  leaseExpiresAtMs: checkoutOperations.leaseExpiresAtMs,
  resultStatus: checkoutOperations.resultStatus,
  resultBody: checkoutOperations.resultBody,
  saleId: checkoutOperations.saleId,
};

/** Lease deadline computed by the database itself, so instances never disagree on time. */
const leaseFromNow = (leaseMs: number) => sql`(CAST(unixepoch('subsec') * 1000 AS INTEGER) + ${leaseMs})`;

/** The checkout's SQL through Drizzle; every guard lives in the WHERE clause. */
export class DrizzleCheckoutStore implements CheckoutStore {
  constructor(private readonly db: DbExecutor) {}

  async now(): Promise<number> {
    const [row] = await this.db.all<{ now: number }>(sql`SELECT ${DB_NOW_MS} AS now`);
    return Number(row.now);
  }

  async claim({ idempotencyKey, requestHash, cashierId, leaseMs }: { idempotencyKey: string; requestHash: string; cashierId: number; leaseMs: number }) {
    const [row] = await this.db
      .insert(checkoutOperations)
      .values({ idempotencyKey, requestHash, cashierId, leaseExpiresAtMs: leaseFromNow(leaseMs) })
      .onConflictDoNothing({ target: checkoutOperations.idempotencyKey })
      .returning({ id: checkoutOperations.id, generation: checkoutOperations.generation });
    return row ?? null;
  }

  async findOperationByKey(idempotencyKey: string): Promise<OperationRow | null> {
    const [row] = await this.db.select(operationColumns).from(checkoutOperations).where(eq(checkoutOperations.idempotencyKey, idempotencyKey)).limit(1);
    return row ?? null;
  }

  async findOperation(id: number): Promise<OperationRow | null> {
    const [row] = await this.db.select(operationColumns).from(checkoutOperations).where(eq(checkoutOperations.id, id)).limit(1);
    return row ?? null;
  }

  private owned(id: number, generation: number) {
    return and(eq(checkoutOperations.id, id), eq(checkoutOperations.state, "PROCESSING"), eq(checkoutOperations.generation, generation));
  }

  async fence(id: number, generation: number): Promise<number> {
    const result = await this.db.update(checkoutOperations).set({ updatedAt: DB_NOW_MS }).where(this.owned(id, generation)).run();
    return result.rowsAffected;
  }

  async finishOperation(
    id: number,
    generation: number,
    finish: { state: "COMPLETED" | "REJECTED" | "FAILED"; status: number; body: string; saleId?: number },
  ): Promise<number> {
    const result = await this.db
      .update(checkoutOperations)
      .set({ state: finish.state, resultStatus: finish.status, resultBody: finish.body, saleId: finish.saleId ?? null, updatedAt: DB_NOW_MS })
      .where(this.owned(id, generation))
      .run();
    return result.rowsAffected;
  }

  async takeOver(id: number, seenGeneration: number, leaseMs: number): Promise<number | null> {
    const [row] = await this.db
      .update(checkoutOperations)
      .set({ generation: sql`${checkoutOperations.generation} + 1`, leaseExpiresAtMs: leaseFromNow(leaseMs), updatedAt: DB_NOW_MS })
      .where(and(this.owned(id, seenGeneration), lt(checkoutOperations.leaseExpiresAtMs, DB_NOW_MS)))
      .returning({ generation: checkoutOperations.generation });
    return row?.generation ?? null;
  }

  async insertPendingAttempt(a: PendingAttempt): Promise<number | null> {
    // The SELECT only yields a row while this request still owns the operation (T5).
    const rows = await this.db.all<{ id: number }>(sql`
      INSERT INTO payment_attempts
        (operation_id, operation_generation, method, amount_cents, status, tendered_cents, change_cents, test_card_id, transfer_reference)
      SELECT o.id, o.generation, ${a.method}, ${a.amountCents}, 'PENDING', ${a.tenderedCents}, ${a.changeCents}, ${a.testCardId}, ${a.transferReference}
      FROM checkout_operations o
      WHERE o.id = ${a.operationId} AND o.state = 'PROCESSING' AND o.generation = ${a.generation}
      RETURNING id`);
    return rows[0]?.id ?? null;
  }

  async settleAttempt(attemptId: number, generation: number, outcome: AttemptOutcome): Promise<number> {
    const changes =
      outcome.status === "APPROVED"
        ? { status: "APPROVED" as const, simulatedDecision: "APPROVED" as const, saleId: outcome.saleId }
        : outcome.status === "REJECTED"
          ? { status: "REJECTED" as const, simulatedDecision: "DECLINED" as const, declineCode: outcome.declineCode }
          : { status: "CHECKOUT_FAILED" as const, failureCode: outcome.failureCode };
    const result = await this.db
      .update(paymentAttempts)
      .set({ ...changes, updatedAt: DB_NOW_MS })
      .where(and(eq(paymentAttempts.id, attemptId), eq(paymentAttempts.status, "PENDING"), eq(paymentAttempts.operationGeneration, generation)))
      .run();
    return result.rowsAffected;
  }

  async interruptStaleAttempts(operationId: number, currentGeneration: number): Promise<number> {
    const result = await this.db
      .update(paymentAttempts)
      .set({ status: "CHECKOUT_FAILED", failureCode: "INTERRUPTED", updatedAt: DB_NOW_MS })
      .where(and(eq(paymentAttempts.operationId, operationId), eq(paymentAttempts.status, "PENDING"), lt(paymentAttempts.operationGeneration, currentGeneration)))
      .run();
    return result.rowsAffected;
  }

  async readSettings(): Promise<{ ivaRateBp: number; version: number }> {
    const [row] = await this.db.select({ ivaRateBp: settings.ivaRateBp, version: settings.version }).from(settings).where(eq(settings.id, 1)).limit(1);
    if (!row) throw new Error("settings row missing: run the seed");
    return row;
  }

  async readProducts(ids: readonly number[]): Promise<CatalogProduct[]> {
    if (ids.length === 0) return [];
    return this.db
      .select({
        id: products.id,
        name: products.name,
        categoryName: categories.name,
        priceCents: products.priceCents,
        active: products.active,
        version: products.version,
      })
      .from(products)
      .innerJoin(categories, eq(categories.id, products.categoryId))
      .where(inArray(products.id, [...ids]));
  }

  async upsertCustomer(c: Extract<CustomerInput, { type: "IDENTIFIED" }>): Promise<number> {
    // The invoice keeps its own snapshot of the name; the customer row holds the latest one.
    const [row] = await this.db
      .insert(customers)
      .values({ idType: c.idType, idNumber: c.idNumber, name: c.name })
      .onConflictDoUpdate({ target: [customers.idType, customers.idNumber], set: { name: c.name, updatedAt: DB_NOW_MS } })
      .returning({ id: customers.id });
    return row.id;
  }

  async insertSale(s: SaleRecord): Promise<number> {
    const [row] = await this.db
      .insert(sales)
      .values({
        checkoutOperationId: s.operationId,
        cashierId: s.cashierId,
        customerId: s.customerId,
        discountType: s.discountType,
        discountValue: s.discountValue,
        subtotalCents: s.subtotalCents,
        discountCents: s.discountCents,
        ivaCents: s.ivaCents,
        totalCents: s.totalCents,
        ivaRateBp: s.ivaRateBp,
        settingsVersion: s.settingsVersion,
        // A new sale goes to the kitchen; the column default (DELIVERED) is only for sales before 0010 (D-047).
        kitchenStatus: "PREPARING",
      })
      .returning({ id: sales.id });
    return row.id;
  }

  async insertSaleItem(saleId: number, item: SaleItemRecord): Promise<number> {
    const [row] = await this.db.insert(saleItems).values({ saleId, ...item }).returning({ id: saleItems.id });
    return row.id;
  }

  async nextInvoiceValue(): Promise<{ value: number; establishment: string; emissionPoint: string }> {
    // The seed creates the row; creating it here too keeps a fresh database usable.
    await this.db.insert(invoiceSequence).values({ id: 1 }).onConflictDoNothing();
    const [row] = await this.db
      .update(invoiceSequence)
      .set({ lastValue: sql`${invoiceSequence.lastValue} + 1` })
      .where(eq(invoiceSequence.id, 1))
      .returning({ value: invoiceSequence.lastValue, establishment: invoiceSequence.establishment, emissionPoint: invoiceSequence.emissionPoint });
    return row;
  }

  async insertInvoice(i: InvoiceRecord): Promise<number> {
    const identified = i.customer.type === "IDENTIFIED" ? i.customer : null;
    const [row] = await this.db
      .insert(invoices)
      .values({
        number: i.number,
        sequenceValue: i.sequenceValue,
        saleId: i.saleId,
        isFinalConsumer: !identified,
        customerIdType: identified?.idType ?? null,
        customerIdNumber: identified?.idNumber ?? null,
        customerName: identified?.name ?? FINAL_CONSUMER_NAME,
        subtotalCents: i.subtotalCents,
        discountCents: i.discountCents,
        ivaCents: i.ivaCents,
        totalCents: i.totalCents,
        ivaRateBp: i.ivaRateBp,
        paymentMethod: i.paymentMethod,
      })
      .returning({ id: invoices.id });
    return row.id;
  }

  async findSaleByOperation(operationId: number) {
    const [row] = await this.db
      .select({ saleId: sales.id, invoiceId: invoices.id, invoiceNumber: invoices.number })
      .from(sales)
      .innerJoin(invoices, eq(invoices.saleId, sales.id))
      .where(eq(sales.checkoutOperationId, operationId))
      .limit(1);
    return row ?? null;
  }
}
