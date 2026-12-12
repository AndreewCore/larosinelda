import { Suspense } from "react";
import { InvoiceListView } from "@/components/billing/invoice-list-view";
import { AccessDenied } from "@/components/staff/access-denied";
import { PageSkeleton } from "@/components/staff/page-skeleton";
import { getPageAccess } from "@/shared/auth/dal";

export const metadata = { title: "Facturas · La Rosinelda" };

/** /admin/facturas — invoice list with filters (administrators). */
export default function InvoicesPage({ searchParams }: PageProps<"/admin/facturas">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Invoices searchParams={searchParams} />
    </Suspense>
  );
}

/** Checks access, then lists invoices with the filters of the URL. */
async function Invoices({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { user, allowed } = await getPageAccess(["ADMIN"], "/admin/facturas");
  if (!allowed) return <AccessDenied user={user} area="las facturas" />;
  return <InvoiceListView basePath="/admin/facturas" searchParams={await searchParams} />;
}
