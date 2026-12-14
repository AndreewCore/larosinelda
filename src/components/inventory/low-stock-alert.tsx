import Link from "next/link";
import { AlertTriangle, CheckCircle2, PackagePlus } from "lucide-react";
import type { LowStockSupply } from "@/modules/inventory/application/ports";
import { formatQuantity } from "@/modules/inventory/domain/supply";

/**
 * Low-stock alert (M5) for the panel and the inventory page: every active
 * supply at or below its minimum, most urgent first, each linking to its page
 * to register an entry. Brown text on a yellow surface (AA, D-018). Each one
 * carries its suggested restock and why (D-046), with a «Registrar entrada»
 * link that opens the entry form with that quantity filled in.
 */
export function LowStockAlert({ supplies }: { supplies: LowStockSupply[] }) {
  if (supplies.length === 0) {
    return (
      <section aria-labelledby="low-stock-title" className="mb-6 flex items-center gap-3 rounded-2xl border border-border bg-card px-5 py-4" data-testid="low-stock-alert">
        <CheckCircle2 className="size-6 shrink-0 text-brand-brown" aria-hidden />
        <h2 id="low-stock-title" className="font-semibold">
          Ningún insumo está bajo su stock mínimo.
        </h2>
      </section>
    );
  }
  return (
    <section aria-labelledby="low-stock-title" role="alert" className="mb-6 rounded-2xl border-2 border-brand-brown bg-brand-yellow px-5 py-4 text-brand-brown" data-testid="low-stock-alert">
      <h2 id="low-stock-title" className="flex items-center gap-2 text-lg font-bold">
        <AlertTriangle className="size-5 shrink-0" aria-hidden />
        Stock bajo: {supplies.length} {supplies.length === 1 ? "insumo" : "insumos"}
      </h2>
      <ul className="mt-3 grid gap-3 lg:grid-cols-2">
        {supplies.map((s) => (
          <li key={s.id} data-testid="low-stock-item" data-supply={s.name} className="min-w-0 rounded-xl bg-[color-mix(in_srgb,var(--brand-white)_55%,transparent)] px-4 py-3">
            <p>
              <Link href={`/admin/inventario/${s.id}`} className="font-semibold underline underline-offset-4 hover:no-underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
                {s.name}
              </Link>
              : {formatQuantity(s.stockQty, s.unit)} (mínimo {formatQuantity(s.minStock, s.unit)})
            </p>
            <p className="mt-1 text-sm break-words" data-testid="restock-reason" data-quantity={s.restock.quantity}>
              {s.restock.reason}
            </p>
            {s.restock.quantity > 0 ? (
              <Link
                href={`/admin/inventario/${s.id}?reponer=${s.restock.quantity}`}
                // The list item already names the supply; repeating it here would make two links answer to its name.
                aria-label={`Registrar entrada (${formatQuantity(s.restock.quantity, s.unit)})`}
                className="mt-2 inline-flex h-10 items-center gap-1.5 rounded-full border-2 border-brand-brown bg-brand-white px-4 text-sm font-semibold hover:bg-brand-beige/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                data-testid="restock-entry"
              >
                <PackagePlus className="size-4" aria-hidden />
                Registrar entrada
              </Link>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
