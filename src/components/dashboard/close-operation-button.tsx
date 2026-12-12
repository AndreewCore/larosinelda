"use client";

import { AlertCircle, CheckCircle2, Loader2, OctagonX } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { callApi } from "@/components/staff/api-client";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

/**
 * «Cerrar como interrumpida» for one stale checkout operation. The first tap
 * asks for confirmation; the second sends it. The server decides: a lease
 * that is still live, or an operation another request already finished, is
 * a 409 and nothing changes.
 */
export function CloseOperationButton({ operationId }: { operationId: number }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  /** First tap arms the confirmation, second tap closes the operation and refreshes the panel. */
  async function onClick() {
    if (!confirming) {
      setError(null);
      setConfirming(true);
      return;
    }
    setSaving(true);
    const result = await callApi<{ message: string }>(`/api/sales/operations/${operationId}/interrupt`, { method: "POST" });
    setSaving(false);
    setConfirming(false);
    if (result.ok) {
      setDone(result.data.message);
      router.refresh();
      return;
    }
    setError(result.message);
    if (result.code === "OPERATION_ALREADY_CLOSED") router.refresh();
  }

  if (done) {
    return (
      <Alert data-testid="close-operation-done">
        <CheckCircle2 aria-hidden />
        <AlertDescription>{done}</AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="space-y-2">
      <div aria-live="assertive" className="space-y-2">
        {error ? (
          <Alert variant="destructive">
            <AlertCircle aria-hidden />
            <AlertDescription data-testid="close-operation-error">{error}</AlertDescription>
          </Alert>
        ) : null}
        {confirming ? (
          <p className="text-sm font-semibold" data-testid="close-operation-confirm">
            ¿Seguro? El cobro no se volverá a ejecutar y no habrá venta. Toca «Confirmar cierre».
          </p>
        ) : null}
      </div>
      <Button type="button" variant={confirming ? "default" : "outline"} size="lg" className="h-11 px-4 text-base" onClick={onClick} disabled={saving} aria-busy={saving} data-testid="close-operation">
        {saving ? <Loader2 className="animate-spin" aria-hidden /> : <OctagonX aria-hidden />}
        {confirming ? "Confirmar cierre" : "Cerrar como interrumpida"}
      </Button>
    </div>
  );
}
