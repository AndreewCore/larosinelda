"use client";

import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { callApi } from "@/components/staff/api-client";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@/modules/auth/domain/password-rules";
import type { ValidationIssue } from "@/shared/errors";
import { FieldError, issueFor } from "./user-fields";

/**
 * Changes one's own password (D-043).
 * - `choose`: right after logging in with a temporary password; it does not
 *   ask for it again and, once saved, goes on to the role's home.
 * - `account`: «Mi cuenta»; asks for the current password and stays.
 * Either way the server closes the user's other sessions.
 */
export function ChangePasswordForm({ mode }: { mode: "choose" | "account" }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issues, setIssues] = useState<readonly ValidationIssue[]>([]);
  const [done, setDone] = useState(false);

  /** Sends the change; `choose` then does a full navigation so the frame re-reads the session. */
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setPending(true);
    setError(null);
    setIssues([]);
    setDone(false);
    const json = {
      ...(mode === "account" ? { currentPassword: data.get("currentPassword") } : {}),
      newPassword: data.get("newPassword"),
      confirmPassword: data.get("confirmPassword"),
    };
    const result = await callApi<{ redirectTo: string }>("/api/account/password", { method: "PUT", json });
    if (!result.ok) {
      setPending(false);
      setError(result.issues.length > 0 ? "Revisa los campos marcados." : result.message);
      setIssues(result.issues);
      return;
    }
    if (mode === "choose") {
      window.location.assign(result.data.redirectTo);
      return;
    }
    form.reset();
    setPending(false);
    setDone(true);
  }

  const currentError = issueFor(issues, "currentPassword");
  const newError = issueFor(issues, "newPassword");
  const confirmError = issueFor(issues, "confirmPassword");
  return (
    <form onSubmit={onSubmit} noValidate className="max-w-md space-y-4" aria-label={mode === "choose" ? "Elige tu contraseña" : "Cambiar contraseña"}>
      {mode === "account" ? (
        <div className="space-y-1.5">
          <Label htmlFor="currentPassword">Contraseña actual</Label>
          <Input id="currentPassword" name="currentPassword" type="password" autoComplete="current-password" required className="h-11 text-base" aria-invalid={currentError ? true : undefined} aria-describedby={currentError ? "currentPassword-error" : undefined} />
          <FieldError id="currentPassword-error" message={currentError} />
        </div>
      ) : null}
      <div className="space-y-1.5">
        <Label htmlFor="newPassword">Nueva contraseña</Label>
        <Input id="newPassword" name="newPassword" type="password" autoComplete="new-password" required minLength={PASSWORD_MIN_LENGTH} maxLength={PASSWORD_MAX_LENGTH} className="h-11 text-base" aria-invalid={newError ? true : undefined} aria-describedby={newError ? "newPassword-hint newPassword-error" : "newPassword-hint"} />
        <p id="newPassword-hint" className="text-sm text-muted-foreground">
          Entre {PASSWORD_MIN_LENGTH} y {PASSWORD_MAX_LENGTH} caracteres. Una frase fácil de recordar sirve.
        </p>
        <FieldError id="newPassword-error" message={newError} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="confirmPassword">Repite la nueva contraseña</Label>
        <Input id="confirmPassword" name="confirmPassword" type="password" autoComplete="new-password" required className="h-11 text-base" aria-invalid={confirmError ? true : undefined} aria-describedby={confirmError ? "confirmPassword-error" : undefined} />
        <FieldError id="confirmPassword-error" message={confirmError} />
      </div>
      <div aria-live="polite">
        {error ? (
          <Alert variant="destructive">
            <AlertCircle aria-hidden />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : done ? (
          <Alert>
            <CheckCircle2 aria-hidden />
            <AlertDescription>Contraseña cambiada. Cerramos tus otras sesiones abiertas.</AlertDescription>
          </Alert>
        ) : null}
      </div>
      <Button type="submit" size="lg" className="h-11" disabled={pending} aria-busy={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
        {pending ? "Guardando…" : mode === "choose" ? "Guardar y continuar" : "Cambiar contraseña"}
      </Button>
    </form>
  );
}
