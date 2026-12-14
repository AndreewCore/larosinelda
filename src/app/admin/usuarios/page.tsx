import { Suspense } from "react";
import { AccessDenied } from "@/components/staff/access-denied";
import { PageBanner } from "@/components/staff/page-banner";
import { PageSkeleton } from "@/components/staff/page-skeleton";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CreateUserForm } from "@/components/users/create-user-form";
import { UserActions } from "@/components/users/user-actions";
import { ROLE_LABEL } from "@/modules/auth/domain/roles";
import { getPageAccess } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";

export const metadata = { title: "Usuarios · La Rosinelda" };

/** /admin/usuarios — staff accounts: create, edit, deactivate and reset passwords (administrators, D-043). */
export default function UsersPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <UsersAdmin />
    </Suspense>
  );
}

/** Checks access and lists every account, active ones first. */
async function UsersAdmin() {
  const { user, allowed } = await getPageAccess(["ADMIN"], "/admin/usuarios");
  if (!allowed) return <AccessDenied user={user} area="los usuarios" />;
  const users = await getContainer().users.list();
  return (
    <>
      <PageBanner title="Usuarios">Quién puede entrar a la caja y al panel. Las cuentas no se borran: se desactivan.</PageBanner>
      <Card className="mb-6">
        <CardHeader>
          <CardTitle>
            <h2 className="text-lg font-bold">Nuevo usuario</h2>
          </CardTitle>
          <CardDescription>Se genera una contraseña temporal que verás una sola vez; la persona la cambia al ingresar.</CardDescription>
        </CardHeader>
        <CardContent>
          <CreateUserForm />
        </CardContent>
      </Card>
      <h2 className="mb-3 text-xl font-bold">Cuentas ({users.length})</h2>
      <ul className="grid gap-3 lg:grid-cols-2" aria-label="Cuentas del personal">
        {users.map((u) => (
          <li
            key={u.id}
            data-testid="user-row"
            data-email={u.email}
            className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-4"
          >
            <div className="min-w-0">
              <p className="font-heading text-lg font-bold break-words">
                {u.name}
                {u.id === user.id ? <span className="ml-2 text-sm font-semibold text-muted-foreground">(tú)</span> : null}
              </p>
              <p className="text-sm break-all text-muted-foreground">{u.email}</p>
            </div>
            <div className="flex flex-wrap gap-2" data-testid="user-badges">
              <Badge className="bg-brand-yellow text-brand-brown">{ROLE_LABEL[u.role]}</Badge>
              {u.active ? (
                <Badge className="bg-brand-sky text-brand-brown">Activo</Badge>
              ) : (
                <Badge className="border-brand-brown-light bg-muted text-brand-brown">Desactivado</Badge>
              )}
              {u.mustChangePassword ? (
                <Badge className="border-brand-red bg-background text-brand-red" data-testid="must-change-badge">
                  Debe cambiar la contraseña
                </Badge>
              ) : null}
            </div>
            <UserActions user={{ id: u.id, name: u.name, email: u.email, role: u.role, active: u.active }} isSelf={u.id === user.id} />
          </li>
        ))}
      </ul>
    </>
  );
}
