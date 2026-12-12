import type { CustomerInput } from "@/modules/sales/domain/normalize";
import type { DeclineCode, PaymentMethod, TestCardId } from "@/modules/sales/domain/payment";
import type { OperationState } from "@/modules/sales/domain/state-machines";
import type { CHECKOUT_FAILURE_CODES } from "@/db/schema/enums";

export type CheckoutFailureCode = (typeof CHECKOUT_FAILURE_CODES)[number];

/** A checkout_operations row as the service needs it. */
export type OperationRow = {
  id: number;
  requestHash: string;
  state: OperationState;
  generation: number;
  leaseExpiresAtMs: number;
  resultStatus: number | null;
  resultBody: string | null;
  saleId: number | null;
};

/** A product as priced and snapshotted by checkout (T12). */
export type CatalogProduct = {
  id: number;
  name: string;
  categoryName: string;
  priceCents: number;
  active: boolean;
  version: number;
};

export type PendingAttempt = {
  operationId: number;
  generation: number;
  method: PaymentMethod;
  amountCents: number;
  tenderedCents: number | null;
  changeCents: number | null;
  testCardId: TestCardId | null;
  transferReference: string | null;
};

/** How a PENDING attempt ends (T4): only through one of these. */
export type AttemptOutcome =
  | { status: "APPROVED"; saleId: number }
  | { status: "REJECTED"; declineCode: DeclineCode }
  | { status: "CHECKOUT_FAILED"; failureCode: CheckoutFailureCode };

export type SaleRecord = {
  operationId: number;
  cashierId: number;
  customerId: number | null;
  discountType: "NONE" | "PERCENT" | "AMOUNT";
  discountValue: number;
  subtotalCents: number;
  discountCents: number;
  ivaCents: number;
  totalCents: number;
  ivaRateBp: number;
  settingsVersion: number;
};

export type SaleItemRecord = {
  productId: number;
  productName: string;
  categoryName: string;
  productVersion: number;
  unitPriceCents: number;
  quantity: number;
  lineSubtotalCents: number;
  lineDiscountCents: number;
  lineTotalCents: number;
};

export type InvoiceRecord = {
  number: string;
  sequenceValue: number;
  saleId: number;
  customer: CustomerInput;
  subtotalCents: number;
  discountCents: number;
  ivaCents: number;
  totalCents: number;
  ivaRateBp: number;
  paymentMethod: PaymentMethod;
};

/**
 * Persistence of the checkout (ARCHITECTURE §5–§6). Bound to the database for
 * the short autocommit steps or to a transaction for the sale itself. Every
 * guarded write returns the rows it touched; the service demands exactly one.
 * Lease times are always the database clock, never the instance's.
 */
export interface CheckoutStore {
  /** The database clock, in ms. */
  now(): Promise<number>;
  /** INSERT … ON CONFLICT DO NOTHING: the new operation (generation 1), or null if the key exists. */
  claim(input: { idempotencyKey: string; requestHash: string; cashierId: number; leaseMs: number }): Promise<{ id: number; generation: number } | null>;
  findOperationByKey(idempotencyKey: string): Promise<OperationRow | null>;
  findOperation(id: number): Promise<OperationRow | null>;
  /** Fence: touches the operation only while PROCESSING at `generation`. */
  fence(id: number, generation: number): Promise<number>;
  /** Terminal state with its stored result, only while PROCESSING at `generation`. */
  finishOperation(id: number, generation: number, finish: { state: Exclude<OperationState, "PROCESSING">; status: number; body: string; saleId?: number }): Promise<number>;
  /** Takeover of an expired lease (T8): the new generation, or null if someone else owns or finished it. */
  takeOver(id: number, seenGeneration: number, leaseMs: number): Promise<number | null>;
  /** INSERT … SELECT guarded by the operation's state and generation (T5): the attempt id, or null. */
  insertPendingAttempt(attempt: PendingAttempt): Promise<number | null>;
  /** PENDING → outcome, guarded by status and generation. */
  settleAttempt(attemptId: number, generation: number, outcome: AttemptOutcome): Promise<number>;
  /** Recovery: PENDING attempts of earlier generations → CHECKOUT_FAILED/INTERRUPTED. */
  interruptStaleAttempts(operationId: number, currentGeneration: number): Promise<number>;
  readSettings(): Promise<{ ivaRateBp: number; version: number }>;
  readProducts(ids: readonly number[]): Promise<CatalogProduct[]>;
  /** Customer id for an identified customer (created once per id type and number). */
  upsertCustomer(customer: Extract<CustomerInput, { type: "IDENTIFIED" }>): Promise<number>;
  insertSale(sale: SaleRecord): Promise<number>;
  insertSaleItem(saleId: number, item: SaleItemRecord): Promise<number>;
  /** `UPDATE invoice_sequence … RETURNING`: the next value with the number prefix. */
  nextInvoiceValue(): Promise<{ value: number; establishment: string; emissionPoint: string }>;
  insertInvoice(invoice: InvoiceRecord): Promise<number>;
  /** The sale and invoice created by an operation, if any (ambiguous COMMIT, recovery). */
  findSaleByOperation(operationId: number): Promise<{ saleId: number; invoiceId: number; invoiceNumber: string } | null>;
}
