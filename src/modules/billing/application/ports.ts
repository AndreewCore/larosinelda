import type { CUSTOMER_ID_TYPES, INVOICE_STATUSES, PAYMENT_METHODS, SALE_STATUSES, TEST_CARD_IDS } from "@/db/schema/enums";

export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/** One row of the invoice list. */
export type InvoiceSummary = {
  id: number;
  number: string;
  issuedAt: number;
  customerName: string;
  isFinalConsumer: boolean;
  totalCents: number;
  paymentMethod: PaymentMethod;
  status: InvoiceStatus;
};

/** A line as it was sold: every field is the snapshot frozen at checkout (T12). */
export type InvoiceLine = {
  id: number;
  productName: string;
  categoryName: string;
  unitPriceCents: number;
  quantity: number;
  lineSubtotalCents: number;
  lineDiscountCents: number;
  lineTotalCents: number;
};

/** Everything the detail and the printed ticket show, read only from the invoice, sale and attempt snapshots. */
export type InvoiceDetail = InvoiceSummary & {
  saleId: number;
  saleStatus: (typeof SALE_STATUSES)[number];
  cashierName: string;
  customerIdType: (typeof CUSTOMER_ID_TYPES)[number] | null;
  customerIdNumber: string | null;
  subtotalCents: number;
  discountCents: number;
  ivaCents: number;
  ivaRateBp: number;
  lines: InvoiceLine[];
  payment: {
    tenderedCents: number | null;
    changeCents: number | null;
    testCardId: (typeof TEST_CARD_IDS)[number] | null;
    transferReference: string | null;
  };
  voided: { reason: string; at: number; byName: string } | null;
};

/** Filters of the list, already validated and converted to database terms. */
export type InvoiceFilter = {
  fromMs?: number;
  toMs?: number;
  status?: InvoiceStatus;
  method?: PaymentMethod;
  sequenceValue?: number;
};

/** What the void transaction needs to know about an invoice before writing. */
export type InvoiceForVoid = { id: number; number: string; status: InvoiceStatus; saleId: number; saleStatus: (typeof SALE_STATUSES)[number] };

/** Invoice reads, and the guarded writes of a void. Bound to the database for reads or to a transaction for writes. */
export interface InvoiceRepository {
  /** A page of invoices, newest number first, and how many match in total. */
  list(filter: InvoiceFilter, page: number, pageSize: number): Promise<{ items: InvoiceSummary[]; total: number }>;
  findDetail(id: number): Promise<InvoiceDetail | null>;
  findForVoid(id: number): Promise<InvoiceForVoid | null>;
  /** `ISSUED → VOIDED`, guarded by `status = 'ISSUED'`; rows updated (0 or 1). */
  markInvoiceVoided(id: number, reason: string, userId: number): Promise<number>;
  /** `COMPLETED → VOIDED`, guarded by `status = 'COMPLETED'`; rows updated (0 or 1). */
  markSaleVoided(saleId: number, userId: number): Promise<number>;
  /** Ids of the SALE_OUT movements of a sale, in ledger order. */
  saleOutMovementIds(saleId: number): Promise<number[]>;
}
