import type { InvoiceListQuery, VoidInvoiceInput } from "@/modules/billing/application/billing.dto";
import type { InvoiceDetail, InvoiceRepository, InvoiceSummary } from "@/modules/billing/application/ports";
import { INVOICE_PAGE_SIZE } from "@/modules/billing/domain/invoice";
import { shopDayRangeMs } from "@/shared/domain/shop-calendar";
import type { InventoryLedger } from "@/modules/inventory/application/ports";
import { assertTransition, INVOICE_TRANSITIONS, SALE_TRANSITIONS } from "@/modules/sales/domain/state-machines";
import type { DbExecutor, Tx } from "@/shared/db/client";
import { expectOneRow } from "@/shared/db/guards";
import type { UnitOfWork } from "@/shared/db/uow";
import { ConflictError, NotFoundError } from "@/shared/errors";

/** Points where tests inject a failure inside the void transaction (R2 applied to voiding). */
export type VoidStep = "afterInvoiceVoided" | "afterSaleVoided" | "afterFirstReturn";

export type BillingServiceDeps = {
  db: DbExecutor;
  uow: UnitOfWork;
  repository: (executor: DbExecutor) => InvoiceRepository;
  ledger: (tx: Tx) => InventoryLedger;
  /** Test hook: runs inside the transaction at each step; a throw rolls everything back. */
  onStep?: (step: VoidStep) => void | Promise<void>;
};

export type InvoicePage = { items: InvoiceSummary[]; total: number; page: number; pageSize: number; pageCount: number };

/** What a successful void answers. */
export type VoidResult = {
  invoice: { id: number; number: string; status: "VOIDED"; voidReason: string };
  /** How many VOID_RETURN movements gave the stock back (one per SALE_OUT). */
  returnedMovements: number;
  /** Plain-language summary for the UI (T13: no money moved, so nothing is refunded). */
  message: string;
};

/** A second void, or a race lost to another void: business error, nothing written. */
export class InvoiceAlreadyVoidedError extends ConflictError {
  constructor(number: string) {
    super("INVOICE_ALREADY_VOIDED", `La factura ${number} ya estaba anulada. No se hizo ningún cambio.`);
  }
}

const invoiceNotFound = () => new NotFoundError("La factura no existe.");

/** The void message. The payment was simulated, so there is no charge to give back (T13). */
export const VOID_MESSAGE =
  "Factura anulada. Los insumos de la venta volvieron al inventario. El pago fue simulado: no hubo cobro, así que no hay dinero que devolver.";

/**
 * Invoice consultation and voiding (M4, ARCHITECTURE §10). Reads come from
 * the invoice, sale-line and payment snapshots, never from today's catalogue.
 */
export class BillingService {
  constructor(private readonly deps: BillingServiceDeps) {}

  private get reader(): InvoiceRepository {
    return this.deps.repository(this.deps.db);
  }

  /** A filtered page of invoices, newest first. */
  async list(query: InvoiceListQuery): Promise<InvoicePage> {
    const { fromMs, toMs } = shopDayRangeMs(query.from, query.to);
    const pageSize = INVOICE_PAGE_SIZE;
    const { items, total } = await this.reader.list(
      { fromMs, toMs, status: query.status, method: query.method, sequenceValue: query.number },
      query.page,
      pageSize,
    );
    return { items, total, page: query.page, pageSize, pageCount: Math.max(1, Math.ceil(total / pageSize)) };
  }

  /** One invoice with its lines; NotFoundError if it does not exist. */
  async get(id: number): Promise<InvoiceDetail> {
    const invoice = await this.reader.findDetail(id);
    if (!invoice) throw invoiceNotFound();
    return invoice;
  }

  /**
   * Voids an invoice in one unit of work: invoice ISSUED → VOIDED, sale
   * COMPLETED → VOIDED (both guarded by their current status), then one
   * VOID_RETURN per SALE_OUT of the sale with the quantity recorded at sale
   * time (T11). The payment attempt stays APPROVED. Any failure rolls back all
   * of it. The invoice number is untouched and never reused (M4).
   */
  async void(id: number, input: VoidInvoiceInput, userId: number): Promise<VoidResult> {
    return this.deps.uow.write(
      async (tx) => {
        const repo = this.deps.repository(tx);
        const ledger = this.deps.ledger(tx);
        const invoice = await repo.findForVoid(id);
        if (!invoice) throw invoiceNotFound();
        if (invoice.status === "VOIDED") throw new InvoiceAlreadyVoidedError(invoice.number);
        assertTransition("invoice", INVOICE_TRANSITIONS, invoice.status, "VOIDED");
        assertTransition("sale", SALE_TRANSITIONS, invoice.saleStatus, "VOIDED");

        // Under BEGIN IMMEDIATE nobody can void in between, but the guard keeps SQL the judge (D-027).
        if ((await repo.markInvoiceVoided(invoice.id, input.reason, userId)) === 0) throw new InvoiceAlreadyVoidedError(invoice.number);
        await this.deps.onStep?.("afterInvoiceVoided");
        expectOneRow({ rowsAffected: await repo.markSaleVoided(invoice.saleId, userId) }, "sale COMPLETED → VOIDED");
        await this.deps.onStep?.("afterSaleVoided");

        const saleOuts = await repo.saleOutMovementIds(invoice.saleId);
        const reason = `Anulación de la factura ${invoice.number}`;
        for (const [index, saleOutId] of saleOuts.entries()) {
          await ledger.reverse({ saleOutId, userId, reason });
          if (index === 0) await this.deps.onStep?.("afterFirstReturn");
        }
        return {
          invoice: { id: invoice.id, number: invoice.number, status: "VOIDED" as const, voidReason: input.reason },
          returnedMovements: saleOuts.length,
          message: VOID_MESSAGE,
        };
      },
      {
        // An ambiguous COMMIT is resolved by reading the invoice back, never by voiding again.
        verifyCommitted: async () => {
          const after = await this.reader.findDetail(id);
          if (after?.status !== "VOIDED" || after.voided?.reason !== input.reason) return undefined;
          const saleOuts = await this.reader.saleOutMovementIds(after.saleId);
          return {
            invoice: { id: after.id, number: after.number, status: "VOIDED" as const, voidReason: input.reason },
            returnedMovements: saleOuts.length,
            message: VOID_MESSAGE,
          };
        },
      },
    );
  }
}
