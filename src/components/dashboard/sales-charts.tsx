import Link from "next/link";
import { FlaskConical } from "lucide-react";
import { money } from "@/components/billing/format";
import { cn } from "@/lib/utils";
import { DEMO_THRESHOLD, type ChartRange, type SalesCharts as Charts } from "@/modules/dashboard/domain/charts";

/** `09:00` style label of an opening hour. */
function hourLabel(hour: number): string {
  return `${String(hour).padStart(2, "0")}:00`;
}

/** «Día / 7 días» toggle: plain links that keep the chosen day, so it works without client JavaScript. */
function RangeToggle({ day, range, isToday }: { day: string; range: ChartRange; isToday: boolean }) {
  const href = (week: boolean) => {
    const params = new URLSearchParams();
    if (!isToday) params.set("day", day);
    if (week) params.set("rango", "7d");
    const query = params.toString();
    return query ? `/admin?${query}` : "/admin";
  };
  const option = (week: boolean, label: string) => {
    const current = (range === "week") === week;
    return (
      <Link
        href={href(week)}
        aria-current={current ? "true" : undefined}
        className={cn(
          "inline-flex h-10 items-center rounded-full px-4 text-sm font-semibold",
          current ? "bg-brand-brown text-brand-white" : "text-brand-brown hover:bg-brand-beige/50",
        )}
      >
        {label}
      </Link>
    );
  };
  return (
    <nav aria-label="Rango de los gráficos" className="inline-flex rounded-full border border-border bg-card p-1" data-testid="chart-range">
      {option(false, "Día")}
      {option(true, "7 días")}
    </nav>
  );
}

/** Vertical bars of tickets per opening hour; the busiest hour is drawn in red, the rest in light brown. */
function HourlyChart({ charts }: { charts: Charts }) {
  const max = Math.max(1, ...charts.hours.map((h) => h.salesCount));
  const peak = charts.hours.reduce((best, h) => (h.salesCount > best.salesCount ? h : best), charts.hours[0]);
  const summary =
    `Tickets por hora, de 09:00 a 19:00${charts.demo ? " (valores de demostración)" : ""}: ` +
    charts.hours.map((h) => `${hourLabel(h.hour)} ${h.salesCount}`).join(", ") +
    `. Hora pico: ${hourLabel(peak.hour)}.`;
  return (
    <section aria-labelledby="chart-hours-title" className="min-w-0 rounded-2xl border border-border bg-card p-5">
      <h3 id="chart-hours-title" className="mb-4 text-lg font-semibold">
        Ventas por hora
      </h3>
      <div role="img" aria-label={summary} data-testid="chart-hours" className="flex h-48 items-end gap-1 sm:gap-2">
        {charts.hours.map((h) => (
          <div key={h.hour} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1" data-testid="chart-hour-bar">
            <span className="text-[0.7rem] font-semibold tabular-nums">{h.salesCount}</span>
            <div
              className={cn("w-full rounded-t-md", h.hour === peak.hour && h.salesCount > 0 ? "bg-brand-red" : "bg-brand-brown-light")}
              style={{ height: `${(h.salesCount / max) * 100}%`, minHeight: h.salesCount > 0 ? 4 : 0 }}
            />
          </div>
        ))}
      </div>
      {/* Hour labels outside role="img" so the summary is the single thing a screen reader hears for the bars. */}
      <div aria-hidden className="mt-1 flex gap-1 border-t border-border pt-1 sm:gap-2">
        {charts.hours.map((h) => (
          <span key={h.hour} className="min-w-0 flex-1 text-center text-[0.65rem] text-muted-foreground tabular-nums">
            {h.hour}
          </span>
        ))}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Hora de inicio (09 = de 09:00 a 10:00). Pico en rojo.</p>
    </section>
  );
}

/** Horizontal bars of units sold per product, best seller first. */
function ProductsChart({ charts }: { charts: Charts }) {
  const max = Math.max(1, ...charts.products.map((p) => p.units));
  const summary =
    `Más vendidos${charts.demo ? " (valores de demostración)" : ""}: ` + charts.products.map((p) => `${p.name} ${p.units} unidades`).join(", ") + ".";
  return (
    <section aria-labelledby="chart-products-title" className="min-w-0 rounded-2xl border border-border bg-card p-5">
      <h3 id="chart-products-title" className="mb-4 text-lg font-semibold">
        Sabores y productos más vendidos
      </h3>
      {charts.products.length === 0 ? (
        <p className="text-muted-foreground">Sin ventas en el rango.</p>
      ) : (
        // Divs, not <ol>/<li>: role="img" removes the list role and axe flags orphaned list items.
        <div role="img" aria-label={summary} data-testid="chart-products" className="space-y-2">
          {charts.products.map((p, i) => (
            <div key={p.name} className="grid grid-cols-[minmax(0,7rem)_1fr_auto] items-center gap-2 sm:grid-cols-[minmax(0,10rem)_1fr_auto]" data-testid="chart-product-bar">
              <span className="truncate text-sm font-medium">{p.name}</span>
              <span className="h-5 min-w-0 rounded-full bg-brand-beige/40">
                <span
                  className={cn("block h-full rounded-full", i === 0 ? "bg-brand-red" : "bg-brand-brown-light")}
                  style={{ width: `${Math.max(2, (p.units / max) * 100)}%` }}
                />
              </span>
              <span className="w-12 text-right text-sm font-semibold tabular-nums">{p.units} u.</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/** One figure of the totals row. */
function Figure({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div className="min-w-0 rounded-2xl border border-border bg-card px-5 py-4">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="text-2xl font-bold tabular-nums" data-testid={testId}>
        {value}
      </p>
    </div>
  );
}

/**
 * The panel's charts (D-045): totals, sales by hour and best sellers, for the
 * day or the seven days ending on it. When the range has fewer than
 * DEMO_THRESHOLD real invoices it draws the demonstration series computed in
 * code, under a visible «Valores de demostración» label; nothing is stored.
 */
export function SalesChartsSection({ charts, day, isToday }: { charts: Charts; day: string; isToday: boolean }) {
  return (
    <section aria-labelledby="charts-title" className="my-6 space-y-4" data-testid="sales-charts" data-demo={charts.demo ? "true" : "false"}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="charts-title" className="text-xl font-bold">
          Gráficos de ventas · {charts.range === "week" ? "últimos 7 días" : "del día"}
        </h2>
        <RangeToggle day={day} range={charts.range} isToday={isToday} />
      </div>
      {charts.demo ? (
        <p
          className="flex items-start gap-2 rounded-xl border border-brand-yellow bg-[color-mix(in_srgb,var(--brand-yellow)_30%,var(--brand-white))] px-4 py-3 text-sm"
          data-testid="charts-demo-label"
        >
          <FlaskConical aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>
            <strong>Valores de demostración.</strong> El rango tiene {charts.realInvoices}{" "}
            {charts.realInvoices === 1 ? "factura real" : "facturas reales"} (menos de {DEMO_THRESHOLD}), así que los gráficos muestran una serie
            de ejemplo calculada en el código. No se guarda en ninguna base.
          </span>
        </p>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-3">
        <Figure label="Total vendido" value={money(charts.totals.totalCents)} testId="chart-total" />
        <Figure label="Tickets" value={String(charts.totals.tickets)} testId="chart-tickets" />
        <Figure label="Ticket promedio" value={money(charts.totals.averageCents)} testId="chart-average" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <HourlyChart charts={charts} />
        <ProductsChart charts={charts} />
      </div>
    </section>
  );
}
