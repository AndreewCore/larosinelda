import Link from "next/link";
import { ShieldX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { homeFor } from "@/modules/auth/application/navigation";
import { ROLE_LABEL } from "@/modules/auth/domain/roles";
import type { SessionUser } from "@/modules/auth/domain/session-user";

/** Shown instead of page content when the user's role may not open it (the API answers 403). */
export function AccessDenied({ user, area }: { user: SessionUser; area: string }) {
  const home = homeFor(user.role);
  return (
    <Card className="mx-auto max-w-lg" role="alert">
      <CardHeader>
        <ShieldX className="mb-2 size-10 text-brand-red" aria-hidden />
        <CardTitle>
          <h1 className="text-xl font-bold">Acceso denegado</h1>
        </CardTitle>
        <CardDescription>
          Tu rol ({ROLE_LABEL[user.role]}) no permite abrir {area}.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild size="lg">
          <Link href={home}>{home === "/pos" ? "Ir a la caja" : "Ir al panel"}</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
