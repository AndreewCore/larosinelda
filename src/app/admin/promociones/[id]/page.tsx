import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PromotionForm } from "@/components/site/promotion-form";
import { PromotionStatusToggle } from "@/components/site/promotion-status-toggle";
import { AccessDenied } from "@/components/staff/access-denied";
import { PageBanner } from "@/components/staff/page-banner";
import { PageSkeleton } from "@/components/staff/page-skeleton";
import { Card, CardContent } from "@/components/ui/card";
import { boundToDay } from "@/modules/promotions/domain/promotion";
import { getPageAccess } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";
import { NotFoundError } from "@/shared/errors";
import { parseIdParam } from "@/shared/http";

export const metadata = { title: "Editar promoción · La Rosinelda" };

/** /admin/promociones/:id — edits or (de)activates one promotion (administrators). */
export default function EditPromotionPage({ params }: PageProps<"/admin/promociones/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <EditPromotion params={params} />
    </Suspense>
  );
}

/** Resolves the id inside <Suspense>, checks access and loads the promotion. */
async function EditPromotion({ params }: { params: Promise<{ id: string }> }) {
  const { id: raw } = await params;
  const { user, allowed } = await getPageAccess(["ADMIN"], `/admin/promociones/${raw}`);
  if (!allowed) return <AccessDenied user={user} area="las promociones" />;
  let promotion;
  try {
    promotion = await getContainer().promotions.get(parseIdParam(raw));
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
  return (
    <>
      <PageBanner title={promotion.title} />
      <div className="mb-6">
        <PromotionStatusToggle id={promotion.id} title={promotion.title} updatedAt={promotion.updatedAt} active={promotion.active} />
      </div>
      <Card>
        <CardContent>
          <PromotionForm
            key={promotion.updatedAt}
            promotion={{
              id: promotion.id,
              title: promotion.title,
              description: promotion.description,
              imageUrl: promotion.imageUrl,
              startsOn: boundToDay(promotion.startsAt),
              endsOn: boundToDay(promotion.endsAt),
              sortOrder: promotion.sortOrder,
              updatedAt: promotion.updatedAt,
            }}
          />
        </CardContent>
      </Card>
    </>
  );
}
