import Link from "next/link";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fieldClassName } from "@/components/ui/field-styles";
import { Label } from "@/components/ui/label";
import { INVOICE_STATUSES, PAYMENT_METHODS } from "@/db/schema/enums";
import { METHOD_FILTER_LABEL, STATUS_LABEL } from "./format";

export type FilterValues = { from?: string; to?: string; status?: string; method?: string; number?: string };

/**
 * Plain GET form: the filters live in the URL, so a filtered list can be
 * reloaded, shared and paged without client JavaScript.
 */
export function InvoiceFilters({ basePath, values }: { basePath: string; values: FilterValues }) {
  return (
    <form method="get" action={basePath} className="mb-6 grid gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-2 lg:grid-cols-6" data-testid="invoice-filters">
      <div className="space-y-1">
        <Label htmlFor="f-number">Número</Label>
        <input id="f-number" name="number" defaultValue={values.number} inputMode="numeric" placeholder="001-001-000000001" className={`${fieldClassName} h-11`} />
      </div>
      <div className="space-y-1">
        <Label htmlFor="f-from">Desde</Label>
        <input id="f-from" name="from" type="date" defaultValue={values.from} className={`${fieldClassName} h-11`} />
      </div>
      <div className="space-y-1">
        <Label htmlFor="f-to">Hasta</Label>
        <input id="f-to" name="to" type="date" defaultValue={values.to} className={`${fieldClassName} h-11`} />
      </div>
      <div className="space-y-1">
        <Label htmlFor="f-status">Estado</Label>
        <select id="f-status" name="status" defaultValue={values.status ?? ""} className={`${fieldClassName} h-11`}>
          <option value="">Todos</option>
          {INVOICE_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1">
        <Label htmlFor="f-method">Forma de pago</Label>
        <select id="f-method" name="method" defaultValue={values.method ?? ""} className={`${fieldClassName} h-11`}>
          <option value="">Todas</option>
          {PAYMENT_METHODS.map((m) => (
            <option key={m} value={m}>
              {METHOD_FILTER_LABEL[m]}
            </option>
          ))}
        </select>
      </div>
      <div className="flex items-end gap-2">
        <Button type="submit" size="lg" className="h-11 flex-1 text-base font-semibold">
          <Search aria-hidden />
          Filtrar
        </Button>
        <Button asChild variant="outline" size="lg" className="h-11">
          <Link href={basePath}>Limpiar</Link>
        </Button>
      </div>
    </form>
  );
}
