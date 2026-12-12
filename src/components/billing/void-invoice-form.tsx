"use client";

import { AlertCircle, Ban, CheckCircle2, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { callApi } from "@/components/staff/api-client";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { fieldClassName } from "@/components/ui/field-styles";
import { Label } from "@/components/ui/label";
import { VOID_REASON_MAX, VOID_REASON_MIN } from "@/modules/billing/domain/invoice";
import { cn } from "@/lib/utils";

type VoidResponse = { invoice: { number: string }; returnedMovements: number; message: string };

/**
 * Voids an invoice with a mandatory reason (administrators). Asks for a
 * second, explicit confirmation; the server validates the reason again and
 * answers 409 if someone else voided it first.
 */
export function VoidInvoiceForm({ invoiceId, number }: { invoiceId: number; number: string }) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const length = reason.trim().replace(/\s+/g, " ").length;
  const tooShort = length < VOID_REASON_MIN;

  /** First submit asks for confirmation; the second sends the void and reloads the invoice. */
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (tooShort) {
      setError(`Escribe el motivo de la anulación (al menos ${VOID_REASON_MIN} caracteres).`);
      return;
    }
    if (!confirming) {
      setError(null);
      setConfirming(true);
      return;
    }
    setSaving(true);
    setError(null);
    const result = await callApi<VoidResponse>(`/api/invoices/${invoiceId}/void`, { method: "POST", json: { reason } });
    setSaving(false);
    setConfirming(false);
    if (result.ok) {
      setDone(result.data.message);
      router.refresh();
      return;
    }
    setError(result.issues[0]?.message ?? result.message);
    if (result.code === "INVOICE_ALREADY_VOIDED") router.refresh();
  }

  if (done) {
    return (
      <Alert data-testid="void-done">
        <CheckCircle2 aria-hidden />
        <AlertDescription>{done}</AlertDescription>
      </Alert>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-3" data-testid="void-form">
      <div className="space-y-1.5">
        <Label htmlFor="void-reason">Motivo de la anulación</Label>
        <textarea
          id="void-reason"
          name="reason"
          rows={3}
          maxLength={VOID_REASON_MAX}
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
            setConfirming(false);
          }}
          aria-invalid={error !== null && tooShort ? true : undefined}
          aria-describedby="void-reason-help"
          placeholder="Ej.: el cliente devolvió el pedido completo"
          className={cn(fieldClassName, "min-h-20 py-2")}
        />
        <p id="void-reason-help" className="text-xs text-muted-foreground">
          Obligatorio, entre {VOID_REASON_MIN} y {VOID_REASON_MAX} caracteres ({length}/{VOID_REASON_MAX}).
        </p>
      </div>
      <p className="text-sm text-muted-foreground">
        Anular devuelve al inventario los insumos de la venta y conserva el número {number}, que no se vuelve a usar. El pago fue simulado: no
        hay dinero que devolver.
      </p>
      <div aria-live="assertive" className="space-y-3">
        {error ? (
          <Alert variant="destructive">
            <AlertCircle aria-hidden />
            <AlertDescription data-testid="void-error">{error}</AlertDescription>
          </Alert>
        ) : null}
        {confirming ? (
          <p className="text-sm font-semibold" data-testid="void-confirm-hint">
            ¿Seguro? Toca «Confirmar anulación» para anular la factura {number}.
          </p>
        ) : null}
      </div>
      <Button type="submit" size="lg" className="h-11 w-full text-base font-semibold" disabled={saving} aria-busy={saving} data-testid="void-submit">
        {saving ? <Loader2 className="animate-spin" aria-hidden /> : <Ban aria-hidden />}
        {confirming ? "Confirmar anulación" : "Anular factura"}
      </Button>
    </form>
  );
}
