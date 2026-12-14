import { connection } from "next/server";
import { Suspense } from "react";
import { KitchenBoard } from "@/components/kitchen/kitchen-board";
import { AccessDenied } from "@/components/staff/access-denied";
import { PageBanner } from "@/components/staff/page-banner";
import { PageSkeleton } from "@/components/staff/page-skeleton";
import { getPageAccess } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";

export const metadata = { title: "Cocina · La Rosinelda" };

/** /pos/cocina — the kitchen screen (D-047), for cashiers and administrators. */
export default function KitchenPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Kitchen />
    </Suspense>
  );
}

/** Checks access, then reads today's orders fresh; the board refreshes itself every 5 s. */
async function Kitchen() {
  await connection();
  const { user, allowed } = await getPageAccess(["ADMIN", "CASHIER"], "/pos/cocina");
  if (!allowed) return <AccessDenied user={user} area="la cocina" />;
  const orders = await getContainer().kitchen.today();
  return (
    <>
      <PageBanner title="Cocina">Pedidos de hoy por turno. Toca el botón de cada tarjeta para avanzarla.</PageBanner>
      <KitchenBoard orders={orders} />
    </>
  );
}
