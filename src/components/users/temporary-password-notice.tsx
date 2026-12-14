"use client";

import { Check, Copy, KeyRound } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";

/**
 * The temporary password, shown once (D-043). It lives only in this
 * component's state: nothing stores it, and «Listo» drops it for good. The
 * administrator copies it or reads it to the person, who must change it on
 * their first login.
 */
export function TemporaryPasswordNotice({
  name,
  email,
  password,
  onDone,
}: {
  name: string;
  email: string;
  password: string;
  onDone: () => void;
}) {
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);

  /** Copies the password to the clipboard; some browsers refuse without HTTPS or permission. */
  async function copy() {
    try {
      await navigator.clipboard.writeText(password);
      setCopied("yes");
    } catch {
      setCopied("failed");
    }
  }

  return (
    <section
      role="status"
      aria-labelledby="temporary-password-title"
      data-testid="temporary-password"
      className="rounded-2xl border-2 border-brand-yellow bg-band-yellow text-brand-brown p-5"
    >
      <h2 id="temporary-password-title" className="flex items-center gap-2 text-lg font-bold">
        <KeyRound className="size-5 shrink-0" aria-hidden />
        Contraseña temporal de {name}
      </h2>
      <p className="mt-1 text-sm">
        Entrégasela a {name} ({email}). <strong>Solo se muestra esta vez:</strong> al cerrar este aviso ya no podrás verla.
        Al ingresar, tendrá que elegir su propia contraseña.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <code
          data-testid="temporary-password-value"
          className="rounded-lg border border-border bg-background px-3 py-2 font-mono text-lg font-semibold tracking-wider break-all select-all"
        >
          {password}
        </code>
        <Button type="button" size="lg" className="h-11" onClick={copy}>
          {copied === "yes" ? <Check aria-hidden /> : <Copy aria-hidden />}
          {copied === "yes" ? "Copiada" : "Copiar"}
        </Button>
        <Button type="button" variant="outline" size="lg" className="h-11" onClick={onDone}>
          Listo
        </Button>
      </div>
      <p aria-live="polite" className="mt-2 min-h-5 text-sm">
        {copied === "failed" ? "No se pudo copiar automáticamente: selecciónala y cópiala a mano." : null}
      </p>
    </section>
  );
}
