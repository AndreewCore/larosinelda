"use client";

import { RotateCcw } from "lucide-react";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/** Error state of a staff segment: never shows internals; offers a retry (Next 16 `retry`). */
export function SegmentError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <Card className="mx-auto max-w-lg" role="alert">
      <CardHeader>
        <CardTitle>
          <h1 className="text-xl font-bold">No pudimos cargar esta página</h1>
        </CardTitle>
        <CardDescription>Revisa tu conexión e inténtalo de nuevo. Si el problema sigue, avisa al administrador.</CardDescription>
      </CardHeader>
      <CardContent>
        <Button size="lg" onClick={() => retry()}>
          <RotateCcw aria-hidden /> Reintentar
        </Button>
      </CardContent>
    </Card>
  );
}
