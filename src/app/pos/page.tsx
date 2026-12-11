import { Suspense } from "react";
import { AccessDenied } from "@/components/staff/access-denied";
import { PageBanner } from "@/components/staff/page-banner";
import { PageSkeleton } from "@/components/staff/page-skeleton";
import { SessionOverview } from "@/components/staff/session-overview";
import { getPageAccess } from "@/shared/auth/dal";

export const metadata = { title: "Caja · La Rosinelda" };

/** /pos — cashiers and administrators. */
export default function PosPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <PosHome />
    </Suspense>
  );
}

/** Verifies session and role against the database before rendering anything. */
async function PosHome() {
  const { user, allowed } = await getPageAccess(["ADMIN", "CASHIER"], "/pos");
  if (!allowed) return <AccessDenied user={user} area="la caja" />;
  return (
    <>
      <PageBanner title="Caja">Hola, {user.name}. El punto de venta se habilita en la fase 4.</PageBanner>
      <SessionOverview user={user} />
    </>
  );
}
