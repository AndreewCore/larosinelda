import { CheckCircle2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ACTION_LABEL, allowedActions } from "@/modules/auth/domain/policy";
import { ROLE_LABEL } from "@/modules/auth/domain/roles";
import type { SessionUser } from "@/modules/auth/domain/session-user";

/** The signed-in user and what the authorisation policy lets their role do (real data, no mock-ups). */
export function SessionOverview({ user }: { user: SessionUser }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Tu sesión</CardTitle>
          <CardDescription>Datos de la cuenta con la que ingresaste.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          <p className="text-lg font-semibold">{user.name}</p>
          <p className="text-muted-foreground">{user.email}</p>
          <Badge className="bg-brand-yellow text-brand-brown">{ROLE_LABEL[user.role]}</Badge>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Permisos de tu rol</CardTitle>
          <CardDescription>Lo que el sistema te permite hacer.</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="space-y-1.5" data-testid="permissions">
            {allowedActions(user.role).map((action) => (
              <li key={action} className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-brand-brown" aria-hidden />
                <span>{ACTION_LABEL[action]}</span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
