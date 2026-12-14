"use client";

import { KeyRound, Loader2, Pencil, Power, PowerOff, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { callApi } from "@/components/staff/api-client";
import type { Role } from "@/modules/auth/domain/roles";
import type { ValidationIssue } from "@/shared/errors";
import { TemporaryPasswordNotice } from "./temporary-password-notice";
import { FieldError, RoleSelect, issueFor } from "./user-fields";

export type ManagedUserView = { id: number; name: string; email: string; role: Role; active: boolean };

type Mode = "idle" | "editing" | "confirm-reset";

/**
 * Actions on one account in /admin/usuarios (D-043): edit name and role,
 * deactivate or reactivate, and reset the password (after a confirmation,
 * since it closes the person's sessions). On one's own row only the name can
 * change; the server enforces the same safeguards and answers 409 otherwise.
 */
export function UserActions({ user, isSelf }: { user: ManagedUserView; isSelf: boolean }) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("idle");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issues, setIssues] = useState<readonly ValidationIssue[]>([]);
  const [temporary, setTemporary] = useState<string | null>(null);

  /** Runs one API call with the shared pending and error state; true on success. */
  async function run(path: string, method: string, json?: unknown): Promise<{ temporaryPassword?: string } | null> {
    setPending(true);
    setError(null);
    setIssues([]);
    const result = await callApi<{ temporaryPassword?: string }>(path, { method, json });
    setPending(false);
    if (!result.ok) {
      setError(result.message);
      setIssues(result.issues);
      return null;
    }
    router.refresh();
    return result.data;
  }

  /** Saves the edited name and, for others, the role. */
  async function onEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const changes = isSelf ? { name: data.get("name") } : { name: data.get("name"), role: data.get("role") };
    if (await run(`/api/users/${user.id}`, "PATCH", changes)) setMode("idle");
  }

  /** Issues a new temporary password and shows it once. */
  async function onReset() {
    const data = await run(`/api/users/${user.id}/password-reset`, "POST");
    if (data?.temporaryPassword) {
      setTemporary(data.temporaryPassword);
      setMode("idle");
    }
  }

  if (temporary) {
    return <TemporaryPasswordNotice name={user.name} email={user.email} password={temporary} onDone={() => setTemporary(null)} />;
  }

  const errorLine = error ? (
    <p role="alert" className="text-sm font-medium text-destructive">
      {error}
    </p>
  ) : null;

  if (mode === "editing") {
    const nameError = issueFor(issues, "name");
    const id = `edit-user-${user.id}`;
    return (
      <form onSubmit={onEdit} noValidate className="grid gap-3 sm:grid-cols-[1fr_12rem]" aria-label={`Editar ${user.name}`}>
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-name`}>Nombre</Label>
          <Input id={`${id}-name`} name="name" defaultValue={user.name} maxLength={80} required className="h-11 text-base" aria-invalid={nameError ? true : undefined} aria-describedby={nameError ? `${id}-name-error` : undefined} />
          <FieldError id={`${id}-name-error`} message={nameError} />
        </div>
        {isSelf ? null : <RoleSelect id={`${id}-role`} defaultValue={user.role} error={issueFor(issues, "role")} />}
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <Button type="submit" size="lg" className="h-11" disabled={pending} aria-busy={pending}>
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
            Guardar
          </Button>
          <Button type="button" variant="outline" size="lg" className="h-11" onClick={() => setMode("idle")} disabled={pending}>
            <X aria-hidden />
            Cancelar
          </Button>
        </div>
        <div className="sm:col-span-2">{errorLine}</div>
      </form>
    );
  }

  if (mode === "confirm-reset") {
    return (
      <div role="group" aria-label={`Restablecer la contraseña de ${user.name}`} className="space-y-3 rounded-xl border border-border bg-muted p-3">
        <p className="text-sm">
          Se generará una contraseña temporal nueva para <strong>{user.name}</strong> y se cerrarán sus sesiones abiertas. ¿Continuar?
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="lg" className="h-11" onClick={onReset} disabled={pending} aria-busy={pending}>
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : <KeyRound aria-hidden />}
            Sí, restablecer
          </Button>
          <Button type="button" variant="outline" size="lg" className="h-11" onClick={() => setMode("idle")} disabled={pending}>
            Cancelar
          </Button>
        </div>
        {errorLine}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="lg" className="h-11" onClick={() => setMode("editing")} aria-label={`Editar ${user.name}`}>
          <Pencil aria-hidden />
          Editar
        </Button>
        {isSelf ? null : (
          <>
            <Button
              type="button"
              variant="outline"
              size="lg"
              className="h-11"
              onClick={() => run(`/api/users/${user.id}`, "PATCH", { active: !user.active })}
              disabled={pending}
              aria-busy={pending}
              aria-label={`${user.active ? "Desactivar" : "Reactivar"} a ${user.name}`}
            >
              {pending ? <Loader2 className="animate-spin" aria-hidden /> : user.active ? <PowerOff aria-hidden /> : <Power aria-hidden />}
              {user.active ? "Desactivar" : "Reactivar"}
            </Button>
            <Button type="button" variant="outline" size="lg" className="h-11" onClick={() => setMode("confirm-reset")} aria-label={`Restablecer contraseña de ${user.name}`}>
              <KeyRound aria-hidden />
              Restablecer contraseña
            </Button>
          </>
        )}
      </div>
      {errorLine}
    </div>
  );
}
