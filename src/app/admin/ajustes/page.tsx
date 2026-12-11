import { Suspense } from "react";
import { IvaForm } from "@/components/settings/iva-form";
import { AccessDenied } from "@/components/staff/access-denied";
import { PageBanner } from "@/components/staff/page-banner";
import { PageSkeleton } from "@/components/staff/page-skeleton";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getPageAccess } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";

export const metadata = { title: "Ajustes · La Rosinelda" };

const dateTime = new Intl.DateTimeFormat("es-EC", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Guayaquil" });

/** /admin/ajustes — business settings: the IVA rate (administrators, R5). */
export default function SettingsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <SettingsAdmin />
    </Suspense>
  );
}

/** Checks access and loads the current settings row. */
async function SettingsAdmin() {
  const { user, allowed } = await getPageAccess(["ADMIN"], "/admin/ajustes");
  if (!allowed) return <AccessDenied user={user} area="los ajustes" />;
  const settings = await getContainer().settings.get();
  return (
    <>
      <PageBanner title="Ajustes" />
      <Card className="max-w-xl">
        <CardHeader>
          <CardTitle>IVA</CardTitle>
          <CardDescription>
            Se aplica a las ventas nuevas. Última modificación: {dateTime.format(settings.updatedAt)}.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <IvaForm ivaRateBp={settings.ivaRateBp} version={settings.version} />
        </CardContent>
      </Card>
    </>
  );
}
