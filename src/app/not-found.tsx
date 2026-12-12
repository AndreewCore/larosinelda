import Link from "next/link";
import { Button } from "@/components/ui/button";

/** 404 for any unknown address, in the site's language and colours. */
export default function NotFound() {
  return (
    <main className="mx-auto flex w-full max-w-lg flex-1 flex-col items-start justify-center gap-4 px-4 py-16">
      <p className="rounded-md bg-brand-yellow px-2 py-0.5 text-sm font-bold text-brand-brown">Error 404</p>
      <h1 className="text-3xl font-bold tracking-tight">Esta página no existe</h1>
      <p className="text-base">Revisa la dirección o vuelve al inicio para ver la carta.</p>
      <Button asChild size="lg">
        <Link href="/">Ir al inicio</Link>
      </Button>
    </main>
  );
}
