"use client";

import { Loader2, Power, PowerOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { callApi } from "@/components/staff/api-client";

/** Deactivates or reactivates a supply (no physical delete: movements and recipes reference it). */
export function SupplyStatusToggle({ id, version, active }: { id: number; version: number; active: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Sends the opposite state with the loaded version, then re-renders with fresh data. */
  async function toggle() {
    setPending(true);
    setError(null);
    const result = await callApi(`/api/inventory/supplies/${id}`, { method: "PATCH", json: { expectedVersion: version, active: !active } });
    if (!result.ok) setError(result.message);
    router.refresh();
    setPending(false);
  }

  return (
    <div className="space-y-2">
      <Button type="button" variant={active ? "outline" : "default"} size="lg" onClick={toggle} disabled={pending} aria-busy={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : active ? <PowerOff aria-hidden /> : <Power aria-hidden />}
        {active ? "Desactivar insumo" : "Activar insumo"}
      </Button>
      {error ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
