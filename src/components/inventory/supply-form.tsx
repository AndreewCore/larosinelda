"use client";

import { AlertCircle, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { fieldClassName } from "@/components/ui/field-styles";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { callApi } from "@/components/staff/api-client";
import { cn } from "@/lib/utils";
import { SUPPLY_UNITS, UNIT_LABEL, type SupplyUnit } from "@/modules/inventory/domain/supply";
import { parseQuantity } from "./quantity-input";

export type EditableSupply = { id: number; name: string; unit: SupplyUnit; minStock: number; version: number };

/**
 * Create a supply (name, unit, minimum and opening stock) or edit one (name
 * and minimum; the unit is fixed once created, D-024). Editing sends the
 * version it loaded, so a concurrent change is reported, not overwritten.
 */
export function SupplyForm({ supply }: { supply?: EditableSupply }) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  /** Checks the quantities here (whole numbers), then saves through the API. */
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const minStock = parseQuantity(String(data.get("minStock") ?? ""));
    const initialQty = supply ? 0 : parseQuantity(String(data.get("initialQty") ?? "0") || "0");
    const local: Record<string, string> = {};
    if (minStock === null) local.minStock = "Escribe un número entero, por ejemplo 500.";
    if (initialQty === null) local.initialQty = "Escribe un número entero, por ejemplo 2000.";
    if (Object.keys(local).length) {
      setFieldErrors(local);
      return;
    }
    const name = String(data.get("name") ?? "");
    setSaving(true);
    setError(null);
    setFieldErrors({});
    const result = supply
      ? await callApi<{ supply: { id: number } }>(`/api/inventory/supplies/${supply.id}`, { method: "PATCH", json: { expectedVersion: supply.version, name, minStock } })
      : await callApi<{ supply: { id: number } }>("/api/inventory/supplies", { method: "POST", json: { name, unit: data.get("unit"), minStock, initialQty } });
    if (result.ok) {
      router.push(`/admin/inventario/${result.data.supply.id}`);
      router.refresh();
      setSaving(false);
      return;
    }
    setSaving(false);
    setError(result.message);
    setFieldErrors(Object.fromEntries(result.issues.map((i) => [i.path, i.message])));
  }

  const invalid = (field: string) => (fieldErrors[field] ? { "aria-invalid": true, "aria-describedby": `${field}-error` } : {});
  const hint = (field: string) =>
    fieldErrors[field] ? (
      <p id={`${field}-error`} className="text-sm font-medium text-destructive">
        {fieldErrors[field]}
      </p>
    ) : null;

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="supply-name">Nombre del insumo</Label>
        <Input id="supply-name" name="name" required maxLength={80} defaultValue={supply?.name} className="h-11" {...invalid("name")} />
        {hint("name")}
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="supply-unit">Unidad</Label>
          {supply ? (
            <p id="supply-unit" className="flex h-11 items-center text-base">
              {UNIT_LABEL[supply.unit].many} ({UNIT_LABEL[supply.unit].short})
            </p>
          ) : (
            <select id="supply-unit" name="unit" defaultValue="g" className={cn(fieldClassName, "h-11")} {...invalid("unit")}>
              {SUPPLY_UNITS.map((u) => (
                <option key={u} value={u}>
                  {UNIT_LABEL[u].many} ({UNIT_LABEL[u].short})
                </option>
              ))}
            </select>
          )}
          {hint("unit")}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="supply-min">Stock mínimo</Label>
          <Input id="supply-min" name="minStock" inputMode="numeric" autoComplete="off" required defaultValue={supply?.minStock ?? ""} placeholder="500" className="h-11" {...invalid("minStock")} />
          {hint("minStock")}
        </div>
        {supply ? null : (
          <div className="space-y-1.5">
            <Label htmlFor="supply-initial">Stock inicial</Label>
            <Input id="supply-initial" name="initialQty" inputMode="numeric" autoComplete="off" placeholder="0" className="h-11" {...invalid("initialQty")} />
            {hint("initialQty")}
          </div>
        )}
      </div>
      <p className="text-sm text-muted-foreground">Cantidades enteras en la unidad base: gramos, mililitros o unidades.</p>
      <div aria-live="assertive" className="space-y-3">
        {error ? (
          <Alert variant="destructive">
            <AlertCircle aria-hidden />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        <Button type="submit" size="lg" className="h-11 w-full text-base font-semibold sm:w-auto" disabled={saving} aria-busy={saving}>
          {saving ? <Loader2 className="animate-spin" aria-hidden /> : null}
          {saving ? "Guardando…" : supply ? "Guardar cambios" : "Crear insumo"}
        </Button>
      </div>
    </form>
  );
}
