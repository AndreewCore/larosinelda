"use client";

import { Loader2, Power, PowerOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { callApi } from "@/components/staff/api-client";

/** Deactivates or reactivates a promotion (no delete); the public site follows on its next visit. */
export function PromotionStatusToggle({ id, title, updatedAt, active }: { id: number; title: string; updatedAt: number; active: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Sends the opposite state with the `updatedAt` this page loaded, then reloads the list. */
  async function toggle() {
    setPending(true);
    setError(null);
    const result = await callApi(`/api/promotions/${id}`, { method: "PATCH", json: { expectedUpdatedAt: updatedAt, active: !active } });
    if (!result.ok) setError(result.message);
    router.refresh();
    setPending(false);
  }

  return (
    <div className="space-y-1">
      <Button type="button" variant="outline" onClick={toggle} disabled={pending} aria-busy={pending} aria-label={`${active ? "Desactivar" : "Activar"} ${title}`}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : active ? <PowerOff aria-hidden /> : <Power aria-hidden />}
        {active ? "Desactivar" : "Activar"}
      </Button>
      {error ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
