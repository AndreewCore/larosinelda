import { Suspense } from "react";
import { PageBanner } from "@/components/staff/page-banner";
import { PageSkeleton } from "@/components/staff/page-skeleton";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChangePasswordForm } from "@/components/users/change-password-form";
import { ACCOUNT_PATH } from "@/modules/auth/application/navigation";
import { ROLE_LABEL } from "@/modules/auth/domain/roles";
import { getPageAccess } from "@/shared/auth/dal";

export const metadata = { title: "Mi cuenta · La Rosinelda" };

/** /cuenta — «Mi cuenta»: who is signed in and how to change one's own password (every role, D-043). */
export default function AccountPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Account />
    </Suspense>
  );
}

/** Reads the session; a temporary password is sent to «Elige tu contraseña» first. */
async function Account() {
  const { user } = await getPageAccess(["ADMIN", "CASHIER"], ACCOUNT_PATH);
  return (
    <>
      <PageBanner title="Mi cuenta" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>
              <h2 className="text-lg font-bold">Tus datos</h2>
            </CardTitle>
            <CardDescription>Para cambiar tu nombre, tu correo o tu rol, pídelo a un administrador.</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2" data-testid="account-details">
              <dt className="font-semibold">Nombre</dt>
              <dd className="min-w-0 break-words">{user.name}</dd>
              <dt className="font-semibold">Correo</dt>
              <dd className="min-w-0 break-all">{user.email}</dd>
              <dt className="font-semibold">Rol</dt>
              <dd>
                <Badge className="bg-brand-yellow text-brand-brown">{ROLE_LABEL[user.role]}</Badge>
              </dd>
            </dl>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>
              <h2 className="text-lg font-bold">Cambiar contraseña</h2>
            </CardTitle>
            <CardDescription>Al cambiarla se cierran tus sesiones en otros equipos; esta sigue abierta.</CardDescription>
          </CardHeader>
          <CardContent>
            <ChangePasswordForm mode="account" />
          </CardContent>
        </Card>
      </div>
    </>
  );
}
