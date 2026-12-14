"use client";

import { AlertCircle, Loader2, PackagePlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { callApi } from "@/components/staff/api-client";
import { UNIT_LABEL, type SupplyUnit } from "@/modules/inventory/domain/supply";
import { parseQuantity } from "./quantity-input";

/**
 * Registers a delivery (ingreso). Sends the ledger position the page loaded,
 * so a double click or a stale page gets a clear 409 instead of adding the
 * same delivery twice.
 */
export function StockEntryForm({ supplyId, unit, lastMovementSeq, suggested }: { supplyId: number; unit: SupplyUnit; lastMovementSeq: number; suggested?: number }) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  /** Validates the quantity locally, records the entry and reloads the page data. */
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const quantity = parseQuantity(String(data.get("quantity") ?? ""));
    if (quantity === null || quantity === 0) {
      setFieldErrors({ quantity: `Escribe una cantidad entera mayor que cero, en ${UNIT_LABEL[unit].many}.` });
      return;
    }
    setSaving(true);
    setError(null);
    setFieldErrors({});
    const result = await callApi(`/api/inventory/supplies/${supplyId}/entries`, {
      method: "POST",
      json: { expectedSeq: lastMovementSeq, quantity, reason: String(data.get("reason") ?? "") },
    });
    setSaving(false);
    if (result.ok) {
      form.reset();
      router.refresh();
      return;
    }
    setError(result.message);
    setFieldErrors(Object.fromEntries(result.issues.map((i) => [i.path, i.message])));
  }

  const invalid = (field: string) => (fieldErrors[field] ? { "aria-invalid": true, "aria-describedby": `entry-${field}-error` } : {});
  const hint = (field: string) =>
    fieldErrors[field] ? (
      <p id={`entry-${field}-error`} className="text-sm font-medium text-destructive">
        {fieldErrors[field]}
      </p>
    ) : null;

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="entry-quantity">Cantidad ({UNIT_LABEL[unit].many})</Label>
        <Input id="entry-quantity" name="quantity" defaultValue={suggested} inputMode="numeric" autoComplete="off" required placeholder="1000" className="h-11" {...invalid("quantity")} />
        {hint("quantity")}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="entry-reason">Motivo</Label>
        <Input id="entry-reason" name="reason" required maxLength={200} placeholder="Compra al proveedor" className="h-11" {...invalid("reason")} />
        {hint("reason")}
      </div>
      <div aria-live="assertive" className="space-y-3">
        {error ? (
          <Alert variant="destructive">
            <AlertCircle aria-hidden />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        <Button type="submit" size="lg" className="h-11 w-full text-base font-semibold" disabled={saving} aria-busy={saving}>
          {saving ? <Loader2 className="animate-spin" aria-hidden /> : <PackagePlus aria-hidden />}
          {saving ? "Registrando…" : "Registrar ingreso"}
        </Button>
      </div>
    </form>
  );
}
