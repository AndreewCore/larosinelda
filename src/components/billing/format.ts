import type { InvoiceStatus, PaymentMethod } from "@/modules/billing/application/ports";
import { Money } from "@/shared/money";

/** Labels and formatters shared by the invoice screens and the printed ticket. */

export const money = (cents: number) => Money.fromCents(cents).format();

export const dateTime = new Intl.DateTimeFormat("es-EC", { dateStyle: "short", timeStyle: "short", timeZone: "America/Guayaquil" });

export const STATUS_LABEL: Record<InvoiceStatus, string> = { ISSUED: "Emitida", VOIDED: "Anulada" };

export const METHOD_FILTER_LABEL: Record<PaymentMethod, string> = {
  CASH: "Efectivo",
  TEST_CARD: "Tarjeta de prueba",
  TRANSFER: "Transferencia",
};

/** Name printed for the buyer: the frozen snapshot, or «Consumidor final». */
export const customerLabel = (invoice: { isFinalConsumer: boolean; customerName: string }) =>
  invoice.isFinalConsumer ? "Consumidor final" : invoice.customerName;
