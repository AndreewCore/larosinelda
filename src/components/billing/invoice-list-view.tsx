import Link from "next/link";
import { AlertCircle } from "lucide-react";
import { PageBanner } from "@/components/staff/page-banner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { invoiceQueryFromParams, InvoiceListQuerySchema } from "@/modules/billing/application/billing.dto";
import { getContainer } from "@/shared/container";
import { customerLabel, dateTime, METHOD_FILTER_LABEL, money } from "./format";
import { InvoiceFilters } from "./invoice-filters";
import { InvoiceStatusBadge } from "./invoice-status-badge";

type SearchParams = Record<string, string | string[] | undefined>;

/**
 * Filtered, paged invoice list, read fresh from the database. Shared by
 * /admin/facturas and /pos/facturas; the page has already checked access.
 */
export async function InvoiceListView({ basePath, searchParams }: { basePath: string; searchParams: SearchParams }) {
  const raw = invoiceQueryFromParams(searchParams);
  const parsed = InvoiceListQuerySchema.safeParse(raw);
  const values = { from: raw.from, to: raw.to, status: raw.status, method: raw.method, number: raw.number };

  if (!parsed.success) {
    return (
      <>
        <PageBanner title="Facturas">Revisa los filtros.</PageBanner>
        <InvoiceFilters basePath={basePath} values={values} />
        <Alert variant="destructive">
          <AlertCircle aria-hidden />
          <AlertDescription data-testid="filter-error">{parsed.error.issues.map((i) => i.message).join(" ")}</AlertDescription>
        </Alert>
      </>
    );
  }

  const page = await getContainer().billing.list(parsed.data);
  const pageHref = (n: number) => {
    const params = new URLSearchParams(Object.entries({ ...values, page: String(n) }).filter((e): e is [string, string] => Boolean(e[1])));
    return `${basePath}?${params}`;
  };

  return (
    <>
      <PageBanner title="Facturas">
        {page.total === 1 ? "1 factura" : `${page.total} facturas`}. Cada número se usa una sola vez, aunque la factura se anule.
      </PageBanner>
      <InvoiceFilters basePath={basePath} values={values} />
      {page.items.length === 0 ? (
        <p className="text-muted-foreground" data-testid="invoice-empty">
          No hay facturas con esos filtros.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full min-w-[640px] text-left text-sm" data-testid="invoice-list">
            <caption className="sr-only">Facturas, de la más reciente a la más antigua</caption>
            <thead className="border-b border-border text-muted-foreground">
              <tr>
                <th scope="col" className="px-3 py-2 font-semibold">Número</th>
                <th scope="col" className="px-3 py-2 font-semibold">Fecha</th>
                <th scope="col" className="px-3 py-2 font-semibold">Cliente</th>
                <th scope="col" className="px-3 py-2 font-semibold">Forma de pago</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Total</th>
                <th scope="col" className="px-3 py-2 font-semibold">Estado</th>
              </tr>
            </thead>
            <tbody>
              {page.items.map((inv) => (
                <tr key={inv.id} className="border-b border-border/60 last:border-0" data-testid="invoice-row" data-number={inv.number}>
                  <td className="px-3 py-2">
                    <Link
                      href={`${basePath}/${inv.id}`}
                      className="inline-flex min-h-11 items-center font-mono font-semibold text-brand-brown underline underline-offset-4 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                    >
                      {inv.number}
                    </Link>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">{dateTime.format(inv.issuedAt)}</td>
                  <td className="px-3 py-2">{customerLabel(inv)}</td>
                  <td className="px-3 py-2">{METHOD_FILTER_LABEL[inv.paymentMethod]}</td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">{money(inv.totalCents)}</td>
                  <td className="px-3 py-2">
                    <InvoiceStatusBadge status={inv.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {page.pageCount > 1 ? (
        <nav aria-label="Páginas" className="mt-4 flex items-center justify-between gap-2">
          {page.page > 1 ? (
            <Button asChild variant="outline" size="lg" className="h-11">
              <Link href={pageHref(page.page - 1)}>Anterior</Link>
            </Button>
          ) : (
            <span />
          )}
          <span className="text-sm text-muted-foreground">
            Página {page.page} de {page.pageCount}
          </span>
          {page.page < page.pageCount ? (
            <Button asChild variant="outline" size="lg" className="h-11">
              <Link href={pageHref(page.page + 1)}>Siguiente</Link>
            </Button>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </>
  );
}
