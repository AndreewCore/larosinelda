/**
 * Invoice consultation and voiding rules (M4, ARCHITECTURE §10). Pure: no
 * Next, Drizzle or Zod.
 */

/** Shortest and longest void reason accepted, after normalisation. */
export const VOID_REASON_MIN = 10;
export const VOID_REASON_MAX = 300;

/** Invoices per page in the list. */
export const INVOICE_PAGE_SIZE = 20;

/**
 * Sequence value searched for by an invoice-number filter: the full printed
 * number ("001-001-000000042") or just its last part, with or without leading
 * zeros ("42"). Null when the text is not such a number.
 */
export function parseInvoiceNumberQuery(text: string): number | null {
  const match = /^(?:\d{3}-\d{3}-)?(\d{1,9})$/.exec(text.trim());
  if (!match) return null;
  const value = Number(match[1]);
  return value >= 1 ? value : null;
}

/**
 * Demo pickup turn printed with the ticket's QR (annex, D-044): the invoice's
 * sequence modulo 100, two digits. Derived from the number so it needs no
 * column; "001-001-000000123" → "23".
 */
export function turnNumber(invoiceNumber: string): string {
  const sequence = parseInvoiceNumberQuery(invoiceNumber) ?? 0;
  return String(sequence % 100).padStart(2, "0");
}

/** Text the demo QR encodes: says it is a demonstration, never a payment or tax code. */
export function turnQrText(invoiceNumber: string): string {
  return `Rosinelda · Turno ${turnNumber(invoiceNumber)} · Factura ${invoiceNumber} · Código de demostración`;
}
