/**
 * Panel charts (D-045): sales by hour of the shop day and best sellers, plus
 * the deterministic demonstration series shown when a range has too few real
 * invoices to draw a readable chart. Pure: no Next, Drizzle or Zod.
 */

/** Opening hours of the shop (09:00–19:00): one bar per hour that starts inside them. */
export const OPEN_HOUR = 9;
export const CLOSE_HOUR = 19;

/** Below this many invoices in the range, the charts show the demonstration series. */
export const DEMO_THRESHOLD = 10;

/** Bars in the best sellers chart. */
export const CHART_TOP_LIMIT = 8;

export type ChartRange = "day" | "week";

export type HourBucket = { hour: number; salesCount: number; totalCents: number };
export type ProductBar = { name: string; units: number };

/** What the panel draws: real figures or, under the threshold, the demonstration series. */
export type SalesCharts = {
  range: ChartRange;
  demo: boolean;
  /** Real invoices in the range, even when the demonstration series is drawn. */
  realInvoices: number;
  hours: HourBucket[];
  products: ProductBar[];
  totals: { totalCents: number; tickets: number; averageCents: number };
};

/**
 * One bucket per opening hour, zeros where nothing was sold. Sales outside the
 * hours (an early or late test) fold into the first or last bar, so the bars
 * always add up to the range's total.
 */
export function hourlyBuckets(rows: readonly HourBucket[]): HourBucket[] {
  const buckets = Array.from({ length: CLOSE_HOUR - OPEN_HOUR }, (_, i) => ({ hour: OPEN_HOUR + i, salesCount: 0, totalCents: 0 }));
  for (const row of rows) {
    const index = Math.min(Math.max(row.hour, OPEN_HOUR), CLOSE_HOUR - 1) - OPEN_HOUR;
    buckets[index].salesCount += row.salesCount;
    buckets[index].totalCents += row.totalCents;
  }
  return buckets;
}

/** Ticket count, total and average ticket of a set of hourly buckets. */
export function chartTotals(hours: readonly HourBucket[]): SalesCharts["totals"] {
  const tickets = hours.reduce((sum, h) => sum + h.salesCount, 0);
  const totalCents = hours.reduce((sum, h) => sum + h.totalCents, 0);
  return { tickets, totalCents, averageCents: tickets === 0 ? 0 : Math.round(totalCents / tickets) };
}

/** Relative weight of each opening hour: quiet morning, lunch bump, peak at 15:00–17:00. */
const DEMO_HOUR_WEIGHTS = [2, 3, 4, 6, 5, 7, 10, 9, 6, 4];
/** Tickets per hour weight in one demonstration day. */
const DEMO_TICKETS_PER_WEIGHT = 2;
/** Average demonstration ticket, in cents: a copa or two cones. */
const DEMO_TICKET_CENTS = 385;
/** Units of each ranked product in one demonstration day, best seller first. */
const DEMO_PRODUCT_UNITS = [34, 29, 25, 21, 18, 15, 12, 9];
/** Used only if the catalogue has no flavours or copas on sale. */
const FALLBACK_NAMES = ["Mora", "Copa Rosinelda", "Chocolate", "Frutilla", "Banana Split", "Guanábana", "Copa Tropical", "Vainilla"];

/** Alternates the items of two lists (a, b, a, b, …), then the rest of the longer one. */
export function interleave<T>(a: readonly T[], b: readonly T[]): T[] {
  const out: T[] = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (i < a.length) out.push(a[i]);
    if (i < b.length) out.push(b[i]);
  }
  return out;
}

/**
 * Demonstration charts: the same shape on every render (no randomness, so the
 * panel and its tests never flicker), scaled by the days in the range and named
 * with real products of the catalogue. Never written to any database.
 */
export function demoCharts(range: ChartRange, catalogueNames: readonly string[], realInvoices: number): SalesCharts {
  const days = range === "week" ? 7 : 1;
  const hours = DEMO_HOUR_WEIGHTS.map((weight, i) => {
    const salesCount = weight * DEMO_TICKETS_PER_WEIGHT * days;
    // A small fixed per-hour spread keeps the ticket bars from mirroring the count bars exactly.
    const ticketCents = DEMO_TICKET_CENTS + ((i * 37) % 60) - 30;
    return { hour: OPEN_HOUR + i, salesCount, totalCents: salesCount * ticketCents };
  });
  const names = [...new Set(catalogueNames)].slice(0, CHART_TOP_LIMIT);
  const ranked = names.length >= 3 ? names : FALLBACK_NAMES;
  const products = ranked.slice(0, CHART_TOP_LIMIT).map((name, i) => ({ name, units: DEMO_PRODUCT_UNITS[i] * days }));
  return { range, demo: true, realInvoices, hours, products, totals: chartTotals(hours) };
}

/**
 * The panel's charts: the real figures when the range has at least
 * DEMO_THRESHOLD invoices, otherwise the demonstration series.
 */
export function resolveCharts(
  range: ChartRange,
  real: { hours: readonly HourBucket[]; products: readonly ProductBar[] },
  catalogueNames: readonly string[],
): SalesCharts {
  const hours = hourlyBuckets(real.hours);
  const totals = chartTotals(hours);
  if (totals.tickets < DEMO_THRESHOLD) return demoCharts(range, catalogueNames, totals.tickets);
  return { range, demo: false, realInvoices: totals.tickets, hours, products: real.products.slice(0, CHART_TOP_LIMIT), totals };
}
