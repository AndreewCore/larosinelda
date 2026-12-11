"use client";

import { AlertCircle, CheckCircle2, Loader2, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { fieldClassName } from "@/components/ui/field-styles";
import { Input } from "@/components/ui/input";
import { callApi } from "@/components/staff/api-client";
import { cn } from "@/lib/utils";
import { UNIT_LABEL, type SupplyUnit } from "@/modules/inventory/domain/supply";
import { parseQuantity } from "./quantity-input";

export type SupplyOption = { id: number; name: string; unit: SupplyUnit; active: boolean };
type Line = { key: number; supplyId: string; quantity: string };

/** Most lines the API accepts (RecipeSchema). */
const MAX_LINES = 20;

/**
 * Edits what one unit of a product consumes: one line per supply with a whole
 * quantity in its base unit. Saves the whole recipe at once with the product
 * version it loaded (a concurrent edit of the product is reported, D-011).
 */
export function RecipeEditor({
  productId,
  version,
  supplies,
  initial,
}: {
  productId: number;
  version: number;
  supplies: SupplyOption[];
  initial: { supplyId: number; quantity: number }[];
}) {
  const router = useRouter();
  const [lines, setLines] = useState<Line[]>(() => initial.map((l, i) => ({ key: i, supplyId: String(l.supplyId), quantity: String(l.quantity) })));
  const [nextKey, setNextKey] = useState(initial.length);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const byId = new Map(supplies.map((s) => [String(s.id), s]));

  /** Updates one field of one line. */
  function update(key: number, field: "supplyId" | "quantity", value: string) {
    setSaved(false);
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, [field]: value } : l)));
  }

  /** Adds an empty line at the end. */
  function addLine() {
    setSaved(false);
    setLines((ls) => [...ls, { key: nextKey, supplyId: "", quantity: "" }]);
    setNextKey((k) => k + 1);
  }

  /** Validates every line here (supply chosen once, whole positive quantity), then saves. */
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaved(false);
    const items: { supplyId: number; quantity: number }[] = [];
    for (const [index, line] of lines.entries()) {
      const quantity = parseQuantity(line.quantity);
      if (!line.supplyId) return setError(`Elige el insumo de la línea ${index + 1}.`);
      if (quantity === null || quantity === 0) return setError(`La cantidad de la línea ${index + 1} debe ser un número entero mayor que cero.`);
      items.push({ supplyId: Number(line.supplyId), quantity });
    }
    if (new Set(items.map((i) => i.supplyId)).size !== items.length) return setError("Cada insumo puede aparecer una sola vez en la receta.");
    setSaving(true);
    setError(null);
    const result = await callApi(`/api/inventory/recipes/${productId}`, { method: "PUT", json: { expectedVersion: version, items } });
    setSaving(false);
    if (!result.ok) return setError(result.message);
    setSaved(true);
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      {lines.length === 0 ? (
        <p className="text-muted-foreground">Sin receta: vender este producto no descuenta insumos.</p>
      ) : (
        <ul className="space-y-3" aria-label="Insumos de la receta">
          {lines.map((line, index) => {
            const unit = byId.get(line.supplyId)?.unit;
            return (
              <li key={line.key} className="grid grid-cols-[1fr_auto] items-end gap-2 sm:grid-cols-[1fr_160px_auto]" data-testid="recipe-line">
                <div className="col-span-2 space-y-1 sm:col-span-1">
                  <label htmlFor={`recipe-supply-${line.key}`} className="text-sm font-medium">
                    Insumo {index + 1}
                  </label>
                  <select
                    id={`recipe-supply-${line.key}`}
                    value={line.supplyId}
                    onChange={(e) => update(line.key, "supplyId", e.target.value)}
                    className={cn(fieldClassName, "h-11")}
                  >
                    <option value="">Elige un insumo…</option>
                    {supplies.map((s) => (
                      <option key={s.id} value={s.id} disabled={!s.active && String(s.id) !== line.supplyId}>
                        {s.name}
                        {s.active ? "" : " (inactivo)"}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor={`recipe-qty-${line.key}`} className="text-sm font-medium">
                    Cantidad{unit ? ` (${UNIT_LABEL[unit].short})` : ""}
                  </label>
                  <Input
                    id={`recipe-qty-${line.key}`}
                    inputMode="numeric"
                    autoComplete="off"
                    value={line.quantity}
                    onChange={(e) => update(line.key, "quantity", e.target.value)}
                    className="h-11"
                  />
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="lg"
                  className="h-11"
                  onClick={() => {
                    setSaved(false);
                    setLines((ls) => ls.filter((l) => l.key !== line.key));
                  }}
                  aria-label={`Quitar insumo ${index + 1}`}
                >
                  <Trash2 aria-hidden />
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      <Button type="button" variant="outline" size="lg" onClick={addLine} disabled={lines.length >= MAX_LINES}>
        <Plus aria-hidden />
        Agregar insumo
      </Button>
      <div aria-live="assertive" className="space-y-3">
        {error ? (
          <Alert variant="destructive">
            <AlertCircle aria-hidden />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        {saved ? (
          <p className="flex items-center gap-2 font-semibold" role="status">
            <CheckCircle2 className="size-5" aria-hidden />
            Receta guardada.
          </p>
        ) : null}
        <Button type="submit" size="lg" className="h-11 w-full text-base font-semibold sm:w-auto" disabled={saving} aria-busy={saving}>
          {saving ? <Loader2 className="animate-spin" aria-hidden /> : null}
          {saving ? "Guardando…" : "Guardar receta"}
        </Button>
      </div>
    </form>
  );
}
