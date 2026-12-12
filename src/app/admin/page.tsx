import { Suspense } from "react";
import { LowStockAlert } from "@/components/inventory/low-stock-alert";
import { AccessDenied } from "@/components/staff/access-denied";
import { PageBanner } from "@/components/staff/page-banner";
import { PageSkeleton } from "@/components/staff/page-skeleton";
import { SessionOverview } from "@/components/staff/session-overview";
import { getPageAccess } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";

export const metadata = { title: "Panel · La Rosinelda" };

/** /admin — administrators only. The session read streams in behind <Suspense>. */
export default function AdminPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AdminHome />
    </Suspense>
  );
}

/** Verifies session and role against the database, then shows the low-stock alert (M5) read fresh. */
async function AdminHome() {
  const { user, allowed } = await getPageAccess(["ADMIN"], "/admin");
  if (!allowed) return <AccessDenied user={user} area="el panel de administración" />;
  const lowStock = await getContainer().inventory.lowStock();
  return (
    <>
      <PageBanner title="Panel de administración">Hola, {user.name}.</PageBanner>
      <LowStockAlert supplies={lowStock} />
      <SessionOverview user={user} />
    </>
  );
}
