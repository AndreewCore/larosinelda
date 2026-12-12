import { Suspense } from "react";
import { PosTerminal } from "@/components/pos/pos-terminal";
import { AccessDenied } from "@/components/staff/access-denied";
import { PageBanner } from "@/components/staff/page-banner";
import { PageSkeleton } from "@/components/staff/page-skeleton";
import { SessionOverview } from "@/components/staff/session-overview";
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

/** Verifies session and role, then reads sellable products and IVA fresh from the database for the till. */
async function PosHome() {
  const { user, allowed } = await getPageAccess(["ADMIN", "CASHIER"], "/pos");
  if (!allowed) return <AccessDenied user={user} area="la caja" />;
  const { catalog, settings } = getContainer();
  const [products, current] = await Promise.all([catalog.listProducts("sellable"), settings.get()]);
  return (
    <>
      <PageBanner title="Caja">Hola, {user.name}. Toca un producto para agregarlo al carrito.</PageBanner>
      <div className="mb-8">
        <PosTerminal
          ivaRateBp={current.ivaRateBp}
          products={products.map((p) => ({ id: p.id, name: p.name, categoryName: p.categoryName, priceCents: p.priceCents, imageUrl: p.imageUrl }))}
        />
      </div>
      <SessionOverview user={user} />
    </>
  );
}
