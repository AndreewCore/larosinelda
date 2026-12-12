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
 * Ecuador (America/Guayaquil) is UTC−5 all year, with no daylight saving, so a
 * calendar day there is a fixed 24 h window of epoch milliseconds.
 */
const SHOP_UTC_OFFSET_MS = -5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Start of the shop's calendar day `yyyy-mm-dd`, in epoch ms. */
export function shopDayStartMs(day: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) throw new RangeError(`Not a calendar day: ${day}`);
  const [, y, m, d] = match;
  const utc = Date.UTC(Number(y), Number(m) - 1, Number(d));
  // Date.UTC rolls 2026-02-31 over to March; such a day does not exist.
  if (new Date(utc).toISOString().slice(0, 10) !== day) throw new RangeError(`Not a calendar day: ${day}`);
  return utc - SHOP_UTC_OFFSET_MS;
}

/** Half-open [from, to) range in epoch ms covering the shop days `from`..`to`, both inclusive. */
export function shopDayRangeMs(from?: string, to?: string): { fromMs?: number; toMs?: number } {
  return {
    fromMs: from === undefined ? undefined : shopDayStartMs(from),
    toMs: to === undefined ? undefined : shopDayStartMs(to) + DAY_MS,
  };
}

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
