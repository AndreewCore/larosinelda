"use client";

import { RotateCcw } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";

/**
 * Error boundary of the public site and the login (the staff areas have their
 * own): a plain message for visitors, never internals, and a retry.
 */
export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <main role="alert" className="mx-auto flex w-full max-w-lg flex-1 flex-col items-start justify-center gap-4 px-4 py-16">
      <h1 className="text-3xl font-bold tracking-tight">No pudimos cargar esta página</h1>
      <p className="text-base">Puede ser un problema de conexión. Inténtalo de nuevo en unos segundos.</p>
      <div className="flex flex-wrap gap-3">
        <Button size="lg" onClick={() => retry()}>
          <RotateCcw aria-hidden /> Reintentar
        </Button>
        <Button asChild size="lg" variant="outline">
          <Link href="/">Ir al inicio</Link>
        </Button>
      </div>
    </main>
  );
}
