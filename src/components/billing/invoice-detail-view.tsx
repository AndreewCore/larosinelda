import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { VOID_MESSAGE } from "@/modules/billing/application/billing-service";
import { can } from "@/modules/auth/domain/policy";
import type { SessionUser } from "@/modules/auth/domain/session-user";
import { getContainer } from "@/shared/container";
import { NotFoundError } from "@/shared/errors";
import { parseIdParam } from "@/shared/http";
import { InvoiceStatusBadge } from "./invoice-status-badge";
import { InvoiceTicket } from "./invoice-ticket";
import { PrintButton } from "./print-button";
import { VoidInvoiceForm } from "./void-invoice-form";

/**
 * One invoice: the printable ticket plus its actions. Printing is open to
 * every role that may read invoices; the void form only appears with
 * `invoices.void` (D-020), and the API enforces it again.
 */
export async function InvoiceDetailView({ rawId, basePath, user }: { rawId: string; basePath: string; user: SessionUser }) {
  let invoice;
  try {
    invoice = await getContainer().billing.get(parseIdParam(rawId));
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
  const canVoid = can(user.role, "invoices.void");

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="invoice-print-area">
        <InvoiceTicket invoice={invoice} />
      </div>
      <div className="space-y-4 print:hidden">
        <Card>
          <CardHeader>
            <CardTitle>
              <h1 className="flex flex-wrap items-center gap-2 text-xl font-bold">
                Factura <span className="font-mono">{invoice.number}</span>
                <InvoiceStatusBadge status={invoice.status} />
              </h1>
            </CardTitle>
            <CardDescription>Los datos son los de la venta: un cambio posterior de precios o nombres no los altera.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <PrintButton />
            <Button asChild variant="outline" size="lg" className="h-11 w-full text-base">
              <Link href={basePath}>
                <ArrowLeft aria-hidden />
                Volver a las facturas
              </Link>
            </Button>
          </CardContent>
        </Card>
        {invoice.status === "ISSUED" ? (
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Anular factura</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {canVoid ? (
                <VoidInvoiceForm invoiceId={invoice.id} number={invoice.number} />
              ) : (
                <p className="text-muted-foreground" data-testid="void-not-allowed">
                  Solo un administrador puede anular facturas.
                </p>
              )}
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Factura anulada</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p data-testid="void-done">{VOID_MESSAGE}</p>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
