import { and, asc, desc, eq, gte, inArray, lt, sql, type SQL } from "drizzle-orm";
import { inventoryMovements, invoices, paymentAttempts, saleItems, sales, users } from "@/db/schema";
import { DB_NOW_MS } from "@/db/schema/_columns";
import type {
  InvoiceDetail,
  InvoiceFilter,
  InvoiceForVoid,
  InvoiceRepository,
  InvoiceSummary,
} from "@/modules/billing/application/ports";
import type { DbExecutor } from "@/shared/db/client";

const summaryColumns = {
  id: invoices.id,
  number: invoices.number,
  issuedAt: invoices.issuedAt,
  customerName: invoices.customerName,
  isFinalConsumer: invoices.isFinalConsumer,
  totalCents: invoices.totalCents,
  paymentMethod: invoices.paymentMethod,
  status: invoices.status,
};

/** Invoices through Drizzle. Pass a transaction to use the guarded void writes inside a unit of work. */
export class DrizzleInvoiceRepository implements InvoiceRepository {
  constructor(private readonly db: DbExecutor) {}

  async list(filter: InvoiceFilter, page: number, pageSize: number): Promise<{ items: InvoiceSummary[]; total: number }> {
    const conditions: SQL[] = [];
    if (filter.fromMs !== undefined) conditions.push(gte(invoices.issuedAt, filter.fromMs));
    if (filter.toMs !== undefined) conditions.push(lt(invoices.issuedAt, filter.toMs));
    if (filter.status) conditions.push(eq(invoices.status, filter.status));
    if (filter.method) conditions.push(eq(invoices.paymentMethod, filter.method));
    if (filter.sequenceValue !== undefined) conditions.push(eq(invoices.sequenceValue, filter.sequenceValue));
    const where = conditions.length ? and(...conditions) : undefined;

    const [{ total }] = await this.db.select({ total: sql<number>`count(*)` }).from(invoices).where(where);
    // The sequence orders invoices exactly as they were issued, without relying on the clock.
    const items = await this.db
      .select(summaryColumns)
      .from(invoices)
      .where(where)
      .orderBy(desc(invoices.sequenceValue))
      .limit(pageSize)
      .offset((page - 1) * pageSize);
    return { items, total };
  }

  async findDetail(id: number): Promise<InvoiceDetail | null> {
    const [row] = await this.db
      .select({
        ...summaryColumns,
        saleId: sales.id,
        saleStatus: sales.status,
        cashierId: sales.cashierId,
        customerIdType: invoices.customerIdType,
        customerIdNumber: invoices.customerIdNumber,
        subtotalCents: invoices.subtotalCents,
        discountCents: invoices.discountCents,
        ivaCents: invoices.ivaCents,
        ivaRateBp: invoices.ivaRateBp,
        voidReason: invoices.voidReason,
        voidedAt: invoices.voidedAt,
        voidedBy: invoices.voidedBy,
      })
      .from(invoices)
      .innerJoin(sales, eq(sales.id, invoices.saleId))
      .where(eq(invoices.id, id));
    if (!row) return null;

    const [lines, [attempt], names] = await Promise.all([
      this.db
        .select({
          id: saleItems.id,
          productName: saleItems.productName,
          categoryName: saleItems.categoryName,
          unitPriceCents: saleItems.unitPriceCents,
          quantity: saleItems.quantity,
          lineSubtotalCents: saleItems.lineSubtotalCents,
          lineDiscountCents: saleItems.lineDiscountCents,
          lineTotalCents: saleItems.lineTotalCents,
        })
        .from(saleItems)
        .where(eq(saleItems.saleId, row.saleId))
        .orderBy(asc(saleItems.id)),
      // The single APPROVED attempt of the sale (UNIQUE(sale_id)); it stays APPROVED after a void.
      this.db
        .select({
          tenderedCents: paymentAttempts.tenderedCents,
          changeCents: paymentAttempts.changeCents,
          testCardId: paymentAttempts.testCardId,
          transferReference: paymentAttempts.transferReference,
        })
        .from(paymentAttempts)
        .where(eq(paymentAttempts.saleId, row.saleId)),
      this.db
        .select({ id: users.id, name: users.name })
        .from(users)
        .where(inArray(users.id, row.voidedBy === null ? [row.cashierId] : [row.cashierId, row.voidedBy])),
    ]);
    const nameOf = (userId: number | null) => names.find((u) => u.id === userId)?.name ?? "—";

    const { voidReason, voidedAt, voidedBy, cashierId, ...invoice } = row;
    return {
      ...invoice,
      cashierName: nameOf(cashierId),
      lines,
      payment: attempt ?? { tenderedCents: null, changeCents: null, testCardId: null, transferReference: null },
      voided: voidReason !== null && voidedAt !== null ? { reason: voidReason, at: voidedAt, byName: nameOf(voidedBy) } : null,
    };
  }

  async findForVoid(id: number): Promise<InvoiceForVoid | null> {
    const [row] = await this.db
      .select({ id: invoices.id, number: invoices.number, status: invoices.status, saleId: invoices.saleId, saleStatus: sales.status })
      .from(invoices)
      .innerJoin(sales, eq(sales.id, invoices.saleId))
      .where(eq(invoices.id, id));
    return row ?? null;
  }

  async markInvoiceVoided(id: number, reason: string, userId: number): Promise<number> {
    const result = await this.db
      .update(invoices)
      .set({ status: "VOIDED", voidReason: reason, voidedAt: DB_NOW_MS, voidedBy: userId })
      .where(and(eq(invoices.id, id), eq(invoices.status, "ISSUED")));
    return result.rowsAffected;
  }

  async markSaleVoided(saleId: number, userId: number): Promise<number> {
    const result = await this.db
      .update(sales)
      .set({ status: "VOIDED", voidedAt: DB_NOW_MS, voidedBy: userId })
      .where(and(eq(sales.id, saleId), eq(sales.status, "COMPLETED")));
    return result.rowsAffected;
  }

  async saleOutMovementIds(saleId: number): Promise<number[]> {
    const rows = await this.db
      .select({ id: inventoryMovements.id })
      .from(inventoryMovements)
      .where(and(eq(inventoryMovements.saleId, saleId), eq(inventoryMovements.type, "SALE_OUT")))
      .orderBy(asc(inventoryMovements.id));
    return rows.map((r) => r.id);
  }
}
