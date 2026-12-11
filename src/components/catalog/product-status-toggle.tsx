"use client";

import { Loader2, Power, PowerOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { callApi } from "@/components/staff/api-client";

/**
 * Deactivates or reactivates a product (no physical delete). A deactivated
 * product leaves the POS at once; past sales keep referencing it.
 */
export function ProductStatusToggle({ id, version, active }: { id: number; version: number; active: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Sends the opposite state with the version this page loaded, then re-renders the page with fresh data. */
  async function toggle() {
    setPending(true);
    setError(null);
    const result = await callApi(`/api/catalog/products/${id}`, { method: "PATCH", json: { expectedVersion: version, active: !active } });
    if (!result.ok) setError(result.message);
    router.refresh();
    setPending(false);
  }

  return (
    <div className="space-y-2">
      <Button type="button" variant={active ? "outline" : "default"} size="lg" onClick={toggle} disabled={pending} aria-busy={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : active ? <PowerOff aria-hidden /> : <Power aria-hidden />}
        {active ? "Desactivar producto" : "Activar producto"}
      </Button>
      {error ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
