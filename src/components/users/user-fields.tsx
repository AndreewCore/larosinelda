import { Label } from "@/components/ui/label";
import { fieldClassName } from "@/components/ui/field-styles";
import { cn } from "@/lib/utils";
import { ROLES, ROLE_LABEL, type Role } from "@/modules/auth/domain/roles";
import type { ValidationIssue } from "@/shared/errors";

/** The first validation message for `path`, if any. */
export function issueFor(issues: readonly ValidationIssue[], path: string): string | undefined {
  return issues.find((issue) => issue.path === path)?.message;
}

/** Native role picker, styled like the other fields (Administrador / Cajero). */
export function RoleSelect({ id, defaultValue, error }: { id: string; defaultValue?: Role; error?: string }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>Rol</Label>
      <select
        id={id}
        name="role"
        defaultValue={defaultValue ?? "CASHIER"}
        className={cn(fieldClassName, "h-11")}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      >
        {ROLES.map((role) => (
          <option key={role} value={role}>
            {ROLE_LABEL[role]}
          </option>
        ))}
      </select>
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}

/** A field's error message, linked from the field by `aria-describedby`. */
export function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="text-sm font-medium text-destructive">
      {message}
    </p>
  );
}
