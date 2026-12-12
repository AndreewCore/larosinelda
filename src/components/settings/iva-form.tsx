"use client";

import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { callApi } from "@/components/staff/api-client";
import { formatIvaPercent, parseIvaPercent } from "@/modules/settings/domain/iva";
import { Money } from "@/shared/money";

const EXAMPLE = Money.fromCents(1000);

/** Edits the IVA rate (R5). Shows what the rate means on a $10.00 sale before saving. */
export function IvaForm({ ivaRateBp, version }: { ivaRateBp: number; version: number }) {
  const router = useRouter();
  const [value, setValue] = useState(formatIvaPercent(ivaRateBp));
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const parsed = parseIvaPercent(value);

  /** Saves the new rate with the version this page loaded. */
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (parsed === null) {
      setMessage({ kind: "error", text: "Escribe un porcentaje entre 0 y 100, con hasta dos decimales." });
      return;
    }
    setPending(true);
    setMessage(null);
    const result = await callApi<{ settings: { ivaRateBp: number } }>("/api/settings", { method: "PUT", json: { ivaRateBp: parsed, expectedVersion: version } });
    setPending(false);
    if (result.ok) {
      setMessage({ kind: "ok", text: `IVA guardado: ${formatIvaPercent(result.data.settings.ivaRateBp)} %.` });
      router.refresh();
    } else {
      setMessage({ kind: "error", text: result.message });
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="max-w-sm space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="iva">IVA (%)</Label>
        <Input
          id="iva"
          name="iva"
          inputMode="decimal"
          autoComplete="off"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-invalid={parsed === null}
          aria-describedby="iva-example"
          className="h-11 text-base"
        />
        <p id="iva-example" className="text-sm text-muted-foreground">
          {parsed === null
            ? "Entre 0 y 100, con hasta dos decimales."
            : `En una venta de ${EXAMPLE.format()}, el IVA sería ${EXAMPLE.percent(parsed).format()}.`}
        </p>
      </div>
      <div aria-live="polite">
        {message ? (
          <Alert variant={message.kind === "error" ? "destructive" : "default"} id="iva-message">
            {message.kind === "error" ? <AlertCircle aria-hidden /> : <CheckCircle2 aria-hidden />}
            <AlertDescription>{message.text}</AlertDescription>
          </Alert>
        ) : null}
      </div>
      <Button type="submit" size="lg" className="h-11" disabled={pending} aria-busy={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
        {pending ? "Guardando…" : "Guardar IVA"}
      </Button>
    </form>
  );
}
