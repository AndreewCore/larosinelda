import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { connection } from "next/server";
import { Suspense } from "react";
import { IceCreamBuilder } from "@/components/site/builder/ice-cream-builder";
import { SiteBand, SiteBandFrame, SiteFooter, SiteHeader } from "@/components/site/site-chrome";
import { cardClass, containerClass, eyebrowClass, pillButtonClass, shadow } from "@/components/site/site-styles";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { getContainer } from "@/shared/container";

export const metadata: Metadata = { title: "Arma tu helado · La Rosinelda", alternates: { canonical: "/arma-tu-helado" } };

/**
 * /arma-tu-helado — the step-by-step ice cream builder (D-038). Options and
 * prices are read from the catalogue on every request; the page ends with the
 * summary to order at the till (no cart, no online order). Noindex like the
 * whole site (D-031).
 */
export default function BuilderPage() {
  return (
    <div className="flex min-h-full flex-1 flex-col bg-brand-white text-brand-brown">
      <Suspense fallback={<SiteBandFrame />}>
        <SiteBand />
      </Suspense>
      <SiteHeader current="arma" />
      <main className={cn(containerClass, "flex-1 pt-6 pb-20 sm:pt-8 sm:pb-24")}>
        <div className="mb-8 flex flex-col gap-2">
          <p className={eyebrowClass}>Paso a paso · Precios sin IVA</p>
          <h1 className="text-5xl leading-none font-light tracking-tight sm:text-7xl">
            Arma tu{" "}
            <span className="inline-block rounded-full border-3 border-brand-brown bg-brand-red px-5 pb-2 font-extrabold text-brand-white">helado</span>
          </h1>
        </div>
        <Suspense fallback={<BuilderSkeleton />}>
          <BuilderContent />
        </Suspense>
      </main>
      <SiteFooter />
    </div>
  );
}

/** Reads the builder's options at request time: prices must be current. */
async function BuilderContent() {
  await connection();
  const menu = await getContainer().site.builderMenu();
  if (!menu) {
    return (
      <div className={cn(cardClass, shadow.brown, "flex flex-col items-start gap-4 bg-brand-white p-7")} data-testid="builder-unavailable">
        <p className="text-xl font-extrabold">Hoy no se puede armar un helado aquí.</p>
        <p>No hay bases o sabores a la venta en este momento. Mira la carta o pregunta en la caja.</p>
        <Link href="/carta" className={pillButtonClass("red", "brown")}>
          Ver la carta
          <ArrowRight className="size-5" strokeWidth={3} aria-hidden />
        </Link>
      </div>
    );
  }
  return <IceCreamBuilder menu={menu} />;
}

/** Placeholder while the database answers. */
function BuilderSkeleton() {
  return (
    <div aria-busy="true" className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-10">
      <span className="sr-only">Cargando…</span>
      <Skeleton className="h-[34svh] rounded-[30px] lg:h-[560px]" />
      <Skeleton className="h-96 rounded-[30px]" />
    </div>
  );
}
