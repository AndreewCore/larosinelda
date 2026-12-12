/**
 * The shop's calendar (Ecuador days), shared by invoices, the panel and
 * promotions. Pure: no Next, Drizzle or Zod.
 */

/**
 * Ecuador (America/Guayaquil) is UTC−5 all year, with no daylight saving, so a
 * calendar day there is a fixed 24 h window of epoch milliseconds.
 */
export const SHOP_UTC_OFFSET_MS = -5 * 60 * 60 * 1000;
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

/** The shop's calendar day (`yyyy-mm-dd`, Ecuador) that contains the instant `ms`. */
export function shopDayOf(ms: number): string {
  return new Date(ms + SHOP_UTC_OFFSET_MS).toISOString().slice(0, 10);
}

/** Half-open [fromMs, toMs) window of one shop day. */
export function shopDayWindow(day: string): { fromMs: number; toMs: number } {
  const { fromMs, toMs } = shopDayRangeMs(day, day);
  return { fromMs: fromMs!, toMs: toMs! };
}
