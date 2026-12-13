import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { BuilderMenu } from "@/modules/site/domain/ice-cream-builder";
import { cn } from "@/lib/utils";
import { cardClass, containerClass, eyebrowClass, pillButtonClass, shadow } from "../site-styles";
import { ScrollToHash } from "../scroll-to-hash";
import { IceCreamBuilder } from "./ice-cream-builder";

/**
 * «Arma tu helado» as a section of the home page (D-039), right after the
 * hero; /arma-tu-helado redirects here. `menu` is read with the rest of the
 * home page on each request; null when no base or flavour is on sale.
 */
export function BuilderSection({ menu }: { menu: BuilderMenu | null }) {
  return (
    <section id="arma-tu-helado" aria-labelledby="builder-title" className="scroll-mt-4 border-b-3 border-brand-brown text-brand-brown">
      <ScrollToHash id="arma-tu-helado" />
      <div className={cn(containerClass, "pt-10 pb-16 sm:pt-14 sm:pb-20")}>
        <div className="mb-8 flex flex-col gap-2">
          <p className={eyebrowClass}>Paso a paso · Precios sin IVA</p>
          <h2 id="builder-title" className="text-5xl leading-none font-light tracking-tight sm:text-6xl">
            Arma tu{" "}
            <span className="inline-block rounded-full border-3 border-brand-brown bg-brand-red px-5 pb-2 font-extrabold text-brand-white">helado</span>
          </h2>
        </div>
        {menu ? (
          <IceCreamBuilder menu={menu} />
        ) : (
          <div className={cn(cardClass, shadow.brown, "flex flex-col items-start gap-4 bg-brand-white p-7")} data-testid="builder-unavailable">
            <p className="text-xl font-extrabold">Hoy no se puede armar un helado aquí.</p>
            <p>No hay bases o sabores a la venta en este momento. Mira la carta o pregunta en la caja.</p>
            <Link href="/carta" className={pillButtonClass("red", "brown")}>
              Ver la carta
              <ArrowRight className="size-5" strokeWidth={3} aria-hidden />
            </Link>
          </div>
        )}
      </div>
    </section>
  );
}
