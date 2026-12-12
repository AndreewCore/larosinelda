import { Banknote, Receipt, Undo2 } from "lucide-react";
import { money } from "@/components/billing/format";
import type { DaySummary } from "@/modules/dashboard/application/dashboard-service";
import type { TopProduct } from "@/modules/dashboard/domain/metrics";
import { METHOD_LABEL } from "@/modules/sales/domain/payment";

/** Long Spanish date of a `yyyy-mm-dd` shop day, read at noon UTC so no time zone can shift it. */
function dayLabel(day: string): string {
  return new Intl.DateTimeFormat("es-EC", { dateStyle: "full", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
}

/** One headline figure. Brown on white card: AA in both themes (D-018). */
function Kpi({ label, value, icon, testId }: { label: string; value: string; icon: React.ReactNode; testId: string }) {
  return (
    <div className="flex min-w-0 items-center gap-4 rounded-2xl border border-border bg-card px-5 py-4">
      <span className="grid size-11 shrink-0 place-items-center rounded-full bg-brand-beige text-brand-brown" aria-hidden>
        {icon}
      </span>
      <div className="min-w-0">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className="text-2xl font-bold tabular-nums" data-testid={testId}>
          {value}
        </p>
      </div>
    </div>
  );
}

/** A ranking of products; the highlighted column is the one it is sorted by. */
function TopList({ title, items, by, testId }: { title: string; items: TopProduct[]; by: "units" | "revenue"; testId: string }) {
  return (
    <section aria-labelledby={`${testId}-title`} className="min-w-0 rounded-2xl border border-border bg-card p-5">
      <h3 id={`${testId}-title`} className="mb-3 text-lg font-semibold">
        {title}
      </h3>
      {items.length === 0 ? (
        <p className="text-muted-foreground">Sin ventas este día.</p>
      ) : (
        <ol className="space-y-2" data-testid={testId}>
          {items.map((p, i) => (
            <li key={p.productId} className="flex items-baseline gap-3" data-testid="top-item" data-product={p.name}>
              <span className="w-5 shrink-0 text-right font-bold text-brand-red tabular-nums">{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{p.name}</span>
                <span className="block text-xs text-muted-foreground">{p.categoryName}</span>
              </span>
              <span className={`shrink-0 tabular-nums ${by === "units" ? "font-bold" : "text-muted-foreground"}`} data-testid="top-units">
                {p.units} u.
              </span>
              <span className={`w-24 shrink-0 text-right tabular-nums ${by === "revenue" ? "font-bold" : "text-muted-foreground"}`} data-testid="top-revenue">
                {money(p.revenueCents)}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/**
 * The day's figures (M6): COMPLETED sales only. Voided, rejected and failed
 * operations never count; the voided ones are shown apart so the total is
 * not mistaken for "everything that happened".
 */
export function DayMetrics({ summary }: { summary: DaySummary }) {
  const { sales, methods } = summary;
  return (
    <div className="space-y-6" data-testid="day-metrics" data-day={summary.day}>
      <p className="text-sm text-muted-foreground first-letter:uppercase">
        {dayLabel(summary.day)} · hora de Ecuador{summary.isToday ? " · hoy" : ""}
      </p>

      <div className="grid gap-4 sm:grid-cols-3">
        <Kpi label="Ventas del día" value={String(sales.salesCount)} icon={<Receipt className="size-5" />} testId="kpi-sales-count" />
        <Kpi label="Total vendido" value={money(sales.totalCents)} icon={<Banknote className="size-5" />} testId="kpi-sales-total" />
        <Kpi label="Anuladas (fuera del total)" value={String(sales.voidedCount)} icon={<Undo2 className="size-5" />} testId="kpi-voided-count" />
      </div>

      <section aria-labelledby="methods-title" className="rounded-2xl border border-border bg-card p-5">
        <h3 id="methods-title" className="mb-3 text-lg font-semibold">
          Total por forma de pago
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[320px] text-left text-sm" data-testid="method-totals">
            <caption className="sr-only">Ventas completadas del día por forma de pago aprobada</caption>
            <thead className="border-b border-border text-muted-foreground">
              <tr>
                <th scope="col" className="py-2 pr-3 font-semibold">Forma de pago</th>
                <th scope="col" className="py-2 pr-3 text-right font-semibold">Ventas</th>
                <th scope="col" className="py-2 text-right font-semibold">Total</th>
              </tr>
            </thead>
            <tbody>
              {methods.map((m) => (
                <tr key={m.method} className="border-b border-border/60" data-testid="method-row" data-method={m.method}>
                  <th scope="row" className="py-2 pr-3 font-medium">{METHOD_LABEL[m.method]}</th>
                  <td className="py-2 pr-3 text-right tabular-nums" data-testid="method-count">{m.salesCount}</td>
                  <td className="py-2 text-right tabular-nums" data-testid="method-total">{money(m.totalCents)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-bold">
                <th scope="row" className="pt-2 pr-3">Total</th>
                <td className="pt-2 pr-3 text-right tabular-nums">{sales.salesCount}</td>
                <td className="pt-2 text-right tabular-nums">{money(sales.totalCents)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <TopList title="Más vendidos por unidades" items={summary.topByUnits} by="units" testId="top-units-list" />
        <TopList title="Más vendidos por importe" items={summary.topByRevenue} by="revenue" testId="top-revenue-list" />
      </div>
      <p className="text-xs text-muted-foreground">Importe de cada producto: total de sus líneas con el descuento aplicado, sin IVA.</p>
    </div>
  );
}
