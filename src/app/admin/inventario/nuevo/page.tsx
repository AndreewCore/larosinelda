import { Suspense } from "react";
import { SupplyForm } from "@/components/inventory/supply-form";
import { AccessDenied } from "@/components/staff/access-denied";
import { PageBanner } from "@/components/staff/page-banner";
import { PageSkeleton } from "@/components/staff/page-skeleton";
import { Card, CardContent } from "@/components/ui/card";
import { getPageAccess } from "@/shared/auth/dal";

export const metadata = { title: "Nuevo insumo · La Rosinelda" };

/** /admin/inventario/nuevo — supply creation form (administrators). */
export default function NewSupplyPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewSupply />
    </Suspense>
  );
}

/** Checks access before showing the form. */
async function NewSupply() {
  const { user, allowed } = await getPageAccess(["ADMIN"], "/admin/inventario/nuevo");
  if (!allowed) return <AccessDenied user={user} area="el inventario" />;
  return (
    <>
      <PageBanner title="Nuevo insumo" />
      <Card className="max-w-2xl">
        <CardContent>
          <SupplyForm />
        </CardContent>
      </Card>
    </>
  );
}
