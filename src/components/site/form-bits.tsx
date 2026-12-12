import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fieldClassName } from "@/components/ui/field-styles";
import { cn } from "@/lib/utils";

type TextFieldProps = {
  name: string;
  label: string;
  defaultValue: string | null | undefined;
  error?: string;
  maxLength: number;
  multiline?: boolean;
  type?: "text" | "email" | "tel" | "url" | "date" | "number";
  hint?: string;
  required?: boolean;
};

/** Labelled text input (or textarea) with its validation message, wired for screen readers. */
export function TextField({ name, label, defaultValue, error, maxLength, multiline, type = "text", hint, required }: TextFieldProps) {
  const describedBy = [error ? `${name}-error` : null, hint ? `${name}-hint` : null].filter(Boolean).join(" ") || undefined;
  const common = { id: name, name, maxLength, required, defaultValue: defaultValue ?? "", "aria-invalid": error ? true : undefined, "aria-describedby": describedBy };
  return (
    <div className="space-y-1.5">
      <Label htmlFor={name}>{label}</Label>
      {multiline ? <textarea rows={4} className={cn(fieldClassName, "py-2")} {...common} /> : <Input type={type} className="h-11" {...common} />}
      {hint ? (
        <p id={`${name}-hint`} className="text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${name}-error`} className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
