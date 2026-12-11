import { Suspense } from "react";
import { AccessDenied } from "@/components/staff/access-denied";
import { PageBanner } from "@/components/staff/page-banner";
import { PageSkeleton } from "@/components/staff/page-skeleton";
import { SessionOverview } from "@/components/staff/session-overview";
import { getPageAccess } from "@/shared/auth/dal";

export const metadata = { title: "Panel · La Rosinelda" };

/** /admin — administrators only. The session read streams in behind <Suspense>. */
export default function AdminPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AdminHome />
    </Suspense>
  );
}

/** Verifies session and role against the database before rendering anything. */
async function AdminHome() {
  const { user, allowed } = await getPageAccess(["ADMIN"], "/admin");
  if (!allowed) return <AccessDenied user={user} area="el panel de administración" />;
  return (
    <>
      <PageBanner title="Panel de administración">Hola, {user.name}.</PageBanner>
      <SessionOverview user={user} />
    </>
  );
}
