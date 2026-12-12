import Link from "next/link";
import { Pencil, Plus } from "lucide-react";
import { Suspense } from "react";
import { PromotionStatusBadge } from "@/components/site/promotion-status-badge";
import { PromotionStatusToggle } from "@/components/site/promotion-status-toggle";
import { AccessDenied } from "@/components/staff/access-denied";
import { PageBanner } from "@/components/staff/page-banner";
import { PageSkeleton } from "@/components/staff/page-skeleton";
import { Button } from "@/components/ui/button";
import { promotionStatus, type Promotion } from "@/modules/promotions/domain/promotion";
import { getPageAccess } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";

export const metadata = { title: "Promociones · La Rosinelda" };

const day = new Intl.DateTimeFormat("es-EC", { dateStyle: "medium", timeZone: "America/Guayaquil" });

/** «Del 1 dic. al 31 dic.», «Desde…», «Hasta…» or «Sin fechas». */
function windowLabel(p: Promotion): string {
  if (p.startsAt !== null && p.endsAt !== null) return `Del ${day.format(p.startsAt)} al ${day.format(p.endsAt)}`;
  if (p.startsAt !== null) return `Desde el ${day.format(p.startsAt)}`;
  if (p.endsAt !== null) return `Hasta el ${day.format(p.endsAt)}`;
  return "Sin fechas";
}

/** /admin/promociones — every promotion and whether the site shows it now (administrators, M8). */
export default function PromotionsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <PromotionsAdmin />
    </Suspense>
  );
}

/** Reads the promotions and the database clock on every request. */
async function PromotionsAdmin() {
  const { user, allowed } = await getPageAccess(["ADMIN"], "/admin/promociones");
  if (!allowed) return <AccessDenied user={user} area="las promociones" />;
  const { promotions, nowMs } = await getContainer().promotions.list();
  return (
    <>
      <PageBanner title="Promociones">Las activas y dentro de sus fechas aparecen en el sitio público.</PageBanner>
      <div className="mb-6">
        <Button asChild size="lg">
          <Link href="/admin/promociones/nuevo">
            <Plus aria-hidden />
            Nueva promoción
          </Link>
        </Button>
      </div>
      {promotions.length === 0 ? (
        <p className="text-base">Todavía no hay promociones. Crea la primera y aparecerá en el sitio.</p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {promotions.map((p) => (
            <li key={p.id} data-testid="promotion-row" data-promotion={p.title} className="flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-card p-4">
              <div className="flex items-start justify-between gap-2">
                <p className="min-w-0 font-semibold break-words">{p.title}</p>
                <PromotionStatusBadge status={promotionStatus(p, nowMs)} />
              </div>
              <p className="text-sm text-muted-foreground">{windowLabel(p)}</p>
              <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-2">
                <PromotionStatusToggle id={p.id} title={p.title} updatedAt={p.updatedAt} active={p.active} />
                <Link
                  href={`/admin/promociones/${p.id}`}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm font-semibold text-brand-brown underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                  aria-label={`Editar ${p.title}`}
                >
                  <Pencil className="size-4" aria-hidden />
                  Editar
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
