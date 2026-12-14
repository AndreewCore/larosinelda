"use client";

import { AlertCircle, Loader2, UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { callApi } from "@/components/staff/api-client";
import type { ValidationIssue } from "@/shared/errors";
import { TemporaryPasswordNotice } from "./temporary-password-notice";
import { FieldError, RoleSelect, issueFor } from "./user-fields";

type Created = { user: { name: string; email: string }; temporaryPassword: string };

/**
 * Creates a staff account (D-043): name, e-mail and role. The server
 * generates the temporary password and this form shows it once.
 */
export function CreateUserForm() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issues, setIssues] = useState<readonly ValidationIssue[]>([]);
  const [created, setCreated] = useState<Created | null>(null);

  /** Sends the new account; on success clears the form and shows the temporary password. */
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setPending(true);
    setError(null);
    setIssues([]);
    const result = await callApi<Created>("/api/users", {
      method: "POST",
      json: { name: data.get("name"), email: data.get("email"), role: data.get("role") },
    });
    setPending(false);
    if (!result.ok) {
      setError(result.message);
      setIssues(result.issues);
      return;
    }
    form.reset();
    setCreated(result.data);
    router.refresh();
  }

  if (created) {
    return (
      <TemporaryPasswordNotice
        name={created.user.name}
        email={created.user.email}
        password={created.temporaryPassword}
        onDone={() => setCreated(null)}
      />
    );
  }

  const nameError = issueFor(issues, "name");
  const emailError = issueFor(issues, "email");
  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4 md:grid-cols-[1fr_1fr_12rem_auto] md:items-start" aria-label="Nuevo usuario">
      <div className="space-y-1.5">
        <Label htmlFor="new-user-name">Nombre</Label>
        <Input id="new-user-name" name="name" autoComplete="off" required maxLength={80} className="h-11 text-base" aria-invalid={nameError ? true : undefined} aria-describedby={nameError ? "new-user-name-error" : undefined} />
        <FieldError id="new-user-name-error" message={nameError} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="new-user-email">Correo</Label>
        <Input id="new-user-email" name="email" type="email" autoComplete="off" required className="h-11 text-base" aria-invalid={emailError ? true : undefined} aria-describedby={emailError ? "new-user-email-error" : undefined} />
        <FieldError id="new-user-email-error" message={emailError} />
      </div>
      <RoleSelect id="new-user-role" error={issueFor(issues, "role")} />
      <Button type="submit" size="lg" className="h-11 md:mt-6.5" disabled={pending} aria-busy={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <UserPlus aria-hidden />}
        {pending ? "Creando…" : "Crear usuario"}
      </Button>
      <div aria-live="polite" className="md:col-span-4">
        {error ? (
          <Alert variant="destructive">
            <AlertCircle aria-hidden />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
      </div>
    </form>
  );
}
