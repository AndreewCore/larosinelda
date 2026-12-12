import { Suspense } from "react";
import { PromotionForm } from "@/components/site/promotion-form";
import { AccessDenied } from "@/components/staff/access-denied";
import { PageBanner } from "@/components/staff/page-banner";
import { PageSkeleton } from "@/components/staff/page-skeleton";
import { Card, CardContent } from "@/components/ui/card";
import { getPageAccess } from "@/shared/auth/dal";

export const metadata = { title: "Nueva promoción · La Rosinelda" };

/** /admin/promociones/nuevo — creates a promotion (administrators). */
export default function NewPromotionPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewPromotion />
    </Suspense>
  );
}

/** Checks access before showing the empty form. */
async function NewPromotion() {
  const { user, allowed } = await getPageAccess(["ADMIN"], "/admin/promociones/nuevo");
  if (!allowed) return <AccessDenied user={user} area="las promociones" />;
  return (
    <>
      <PageBanner title="Nueva promoción" />
      <Card>
        <CardContent>
          <PromotionForm />
        </CardContent>
      </Card>
    </>
  );
}
