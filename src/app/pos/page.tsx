import { Suspense } from "react";
import { SellableProducts } from "@/components/catalog/sellable-products";
import { AccessDenied } from "@/components/staff/access-denied";
import { PageBanner } from "@/components/staff/page-banner";
import { PageSkeleton } from "@/components/staff/page-skeleton";
import { SessionOverview } from "@/components/staff/session-overview";
import { formatIvaPercent } from "@/modules/settings/domain/iva";
import { getPageAccess } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";

export const metadata = { title: "Caja · La Rosinelda" };

/** /pos — cashiers and administrators. */
export default function PosPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <PosHome />
    </Suspense>
  );
}

/** Verifies session and role, then reads sellable products and IVA fresh from the database. */
async function PosHome() {
  const { user, allowed } = await getPageAccess(["ADMIN", "CASHIER"], "/pos");
  if (!allowed) return <AccessDenied user={user} area="la caja" />;
  const { catalog, settings } = getContainer();
  const [products, current] = await Promise.all([catalog.listProducts("sellable"), settings.get()]);
  return (
    <>
      <PageBanner title="Caja">Hola, {user.name}. El cobro se habilita en la fase 4.</PageBanner>
      <section aria-labelledby="pos-products" className="mb-8">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="pos-products" className="text-lg font-bold">
            Productos disponibles
          </h2>
          <p className="text-sm text-muted-foreground" data-testid="pos-iva">
            IVA vigente: {formatIvaPercent(current.ivaRateBp)} %
          </p>
        </div>
        <SellableProducts products={products} />
      </section>
      <SessionOverview user={user} />
    </>
  );
}
