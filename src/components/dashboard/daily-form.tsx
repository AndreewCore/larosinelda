"use client";

import { AlertCircle, CheckCircle2, IceCreamCone, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { callApi } from "@/components/staff/api-client";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { fieldClassName } from "@/components/ui/field-styles";
import { Label } from "@/components/ui/label";
import { DAILY_NOTE_MAX } from "@/modules/site/application/site.dto";
import type { DailySetting } from "@/modules/site/application/site-service";

type Option = { id: number; name: string; categoryName: string };

/**
 * «Helado del día» (D-045): the admin picks a flavour or copa on sale and an
 * optional short note; «Quitar» takes the card off the home page.
 */
export function DailyForm({ daily, options }: { daily: DailySetting; options: Option[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  /** Sends the pick (or null to remove it) and refreshes the panel with what was stored. */
  async function save(productId: number | null, note: string) {
    setBusy(true);
    setMessage(null);
    const result = await callApi("/api/site/daily", { method: "PUT", json: { productId, note } });
    setBusy(false);
    if (!result.ok) {
      setMessage({ kind: "error", text: result.issues[0]?.message ?? result.message });
      return;
    }
    setMessage({ kind: "ok", text: productId === null ? "Helado del día quitado de la portada." : "Helado del día guardado. La portada ya lo muestra." });
    router.refresh();
  }

  /** Saves the chosen product; an empty choice is the same as «Quitar». */
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const id = String(data.get("dailyProductId") ?? "");
    void save(id === "" ? null : Number(id), String(data.get("dailyNote") ?? ""));
  }

  return (
    <section aria-labelledby="daily-title" className="my-6 rounded-2xl border border-border bg-card p-5" data-testid="daily-form">
      <h2 id="daily-title" className="mb-1 flex items-center gap-2 text-xl font-bold">
        <IceCreamCone aria-hidden className="size-5 text-brand-red" />
        Helado del día
      </h2>
      <p className="mb-4 text-sm text-muted-foreground">Se destaca en la portada con su foto y su precio. Sin elegir, la portada no muestra nada.</p>
      <form onSubmit={onSubmit} className="grid gap-4 md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)_auto] md:items-end">
        <div className="space-y-1.5">
          <Label htmlFor="dailyProductId">Producto</Label>
          <select id="dailyProductId" name="dailyProductId" defaultValue={daily.productId ?? ""} className={`${fieldClassName} h-11 w-full`}>
            <option value="">Ninguno</option>
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name} · {o.categoryName}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="dailyNote">Texto corto (opcional)</Label>
          <input id="dailyNote" name="dailyNote" maxLength={DAILY_NOTE_MAX} defaultValue={daily.note ?? ""} placeholder="Recién hecho esta mañana" className={`${fieldClassName} h-11 w-full`} />
        </div>
        <div className="flex gap-2">
          <Button type="submit" size="lg" className="h-11" disabled={busy}>
            {busy ? <Loader2 aria-hidden className="animate-spin" /> : null}
            Guardar
          </Button>
          {daily.productId !== null ? (
            <Button type="button" variant="outline" size="lg" className="h-11" disabled={busy} onClick={() => void save(null, "")}>
              Quitar
            </Button>
          ) : null}
        </div>
      </form>
      {message ? (
        <Alert variant={message.kind === "error" ? "destructive" : "default"} className="mt-4" role="status">
          {message.kind === "error" ? <AlertCircle aria-hidden /> : <CheckCircle2 aria-hidden />}
          <AlertDescription data-testid="daily-message">{message.text}</AlertDescription>
        </Alert>
      ) : null}
    </section>
  );
}
