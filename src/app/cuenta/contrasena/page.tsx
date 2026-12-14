import { KeyRound } from "lucide-react";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/staff/page-skeleton";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChangePasswordForm } from "@/components/users/change-password-form";
import { ACCOUNT_PATH, CHOOSE_PASSWORD_PATH } from "@/modules/auth/application/navigation";
import { requireSignedInPageUser } from "@/shared/auth/dal";

export const metadata = { title: "Elige tu contraseña · La Rosinelda" };

/**
 * /cuenta/contrasena — «Elige tu contraseña» (D-043). Every staff page sends
 * a user here while their password is temporary; anyone else changes it in
 * «Mi cuenta», which asks for the current one.
 */
export default function ChoosePasswordPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ChoosePassword />
    </Suspense>
  );
}

/** Only for a temporary password; otherwise «Mi cuenta». */
async function ChoosePassword() {
  const user = await requireSignedInPageUser(CHOOSE_PASSWORD_PATH);
  if (!user.mustChangePassword) redirect(ACCOUNT_PATH);
  return (
    <Card className="mx-auto max-w-lg">
      <CardHeader>
        <KeyRound className="mb-2 size-10 text-brand-brown" aria-hidden />
        <CardTitle>
          <h1 className="text-2xl font-bold">Elige tu contraseña</h1>
        </CardTitle>
        <CardDescription>
          Hola, {user.name}. Ingresaste con una contraseña temporal: elige la tuya para continuar. Debe ser distinta de la temporal.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ChangePasswordForm mode="choose" />
      </CardContent>
    </Card>
  );
}
