import { Suspense } from "react";
import { InvoiceDetailView } from "@/components/billing/invoice-detail-view";
import { AccessDenied } from "@/components/staff/access-denied";
import { PageSkeleton } from "@/components/staff/page-skeleton";
import { getPageAccess } from "@/shared/auth/dal";

export const metadata = { title: "Factura · La Rosinelda" };

/** /pos/facturas/:id — printable invoice (cashiers and administrators; only administrators see the void form). */
export default function InvoicePage({ params }: PageProps<"/pos/facturas/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Invoice params={params} />
    </Suspense>
  );
}

/** Resolves the id inside <Suspense>, checks access and shows the invoice. */
async function Invoice({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user, allowed } = await getPageAccess(["ADMIN", "CASHIER"], `/pos/facturas/${id}`);
  if (!allowed) return <AccessDenied user={user} area="las facturas" />;
  return <InvoiceDetailView rawId={id} basePath="/pos/facturas" user={user} />;
}
