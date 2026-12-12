"use client";

import { AlertCircle, Loader2 } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type LoginResponse = { redirectTo?: string; error?: { code: string; message: string } };

/** Staff login form. Posts to the Route Handler; the session cookie is set server-side (httpOnly). */
export function LoginForm() {
  const next = useSearchParams().get("next") ?? undefined;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Sends the credentials and, on success, does a full navigation to the role's page. */
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: data.get("email"), password: data.get("password"), next }),
      });
      const body = (await res.json().catch(() => ({}))) as LoginResponse;
      if (res.ok && body.redirectTo) {
        window.location.assign(body.redirectTo);
        return;
      }
      setError(
        res.status === 422
          ? "Revisa el correo y la contraseña."
          : (body.error?.message ?? "No se pudo iniciar sesión. Intenta de nuevo."),
      );
    } catch {
      setError("No hay conexión con el servidor. Revisa tu red e intenta de nuevo.");
    }
    setPending(false);
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate aria-describedby={error ? "login-error" : undefined}>
      <div className="space-y-1.5">
        <Label htmlFor="email">Correo</Label>
        <Input id="email" name="email" type="email" autoComplete="username" required className="h-11 text-base" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="password">Contraseña</Label>
        <Input id="password" name="password" type="password" autoComplete="current-password" required className="h-11 text-base" />
      </div>
      <div aria-live="assertive">
        {error ? (
          <Alert variant="destructive" id="login-error">
            <AlertCircle aria-hidden />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
      </div>
      <Button type="submit" size="lg" className="h-11 w-full text-base font-semibold" disabled={pending} aria-busy={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
        {pending ? "Ingresando…" : "Ingresar"}
      </Button>
    </form>
  );
}
