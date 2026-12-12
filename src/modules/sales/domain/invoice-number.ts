/** Internal invoice numbers (M4, not SRI): "001-001-000000042". Pure. */

/** Largest sequence value that fits the 9-digit part (mirrors the CHECK on invoice_sequence). */
export const MAX_INVOICE_SEQUENCE = 999_999_999;

/** Formats establishment, emission point and sequence value as the printed invoice number. */
export function formatInvoiceNumber(establishment: string, emissionPoint: string, value: number): string {
  if (!/^\d{3}$/.test(establishment) || !/^\d{3}$/.test(emissionPoint)) throw new RangeError("Establishment and emission point are 3 digits");
  if (!Number.isSafeInteger(value) || value < 1 || value > MAX_INVOICE_SEQUENCE) throw new RangeError(`Invoice sequence out of range: ${value}`);
  return `${establishment}-${emissionPoint}-${String(value).padStart(9, "0")}`;
}
