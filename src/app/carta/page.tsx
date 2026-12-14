import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { connection } from "next/server";
import { Suspense } from "react";
import { CartaBrowser } from "@/components/site/carta-browser";
import { SiteBand, SiteBandFrame, SiteFooter, SiteHeader } from "@/components/site/site-chrome";
import { cardClass, containerClass, eyebrowClass, shadow, skyAfternoonBgClass } from "@/components/site/site-styles";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { ShopInfo } from "@/modules/site/domain/shop-info";
import { getContainer } from "@/shared/container";

export const metadata: Metadata = { title: "Carta · La Rosinelda", alternates: { canonical: "/carta" } };

/**
 * /carta — the full public menu (M8): every sellable product of every active
 * category, read from the database on each request, with the category
 * filter and search of the redesign (D-035). Noindex like the whole site.
 */
export default function CartaPage() {
  return (
    <div data-testid="public-page" className={cn("relative isolate flex min-h-full flex-1 flex-col text-brand-brown", skyAfternoonBgClass)}>
      {/* «Desde 1988» watermark over the sky, behind every section (decorative). */}
      <div aria-hidden data-testid="since-1988" className="since-1988-backdrop pointer-events-none absolute inset-0 -z-10" />
      <Suspense fallback={<SiteBandFrame />}>
        <SiteBand />
      </Suspense>
      <SiteHeader current="carta" />
      <main className={cn(containerClass, "flex-1 pt-6 pb-20 sm:pt-8 sm:pb-24")}>
        <Suspense fallback={<CartaSkeleton />}>
          <CartaContent />
        </Suspense>
      </main>
      <SiteFooter />
    </div>
  );
}

/** Reads the menu and the shop's hours at request time. */
async function CartaContent() {
  await connection(); // never prerendered: prices must be current
  const { shop, menu } = await getContainer().site.publicSite();
  return <CartaBrowser menu={menu} aside={<VisitCard shop={shop} />} />;
}

/** Yellow card under the categories: today's hours and the way to the contact card. */
function VisitCard({ shop }: { shop: ShopInfo }) {
  if (!shop.openingHours && !shop.address) return null;
  return (
    <div className={cn(cardClass, shadow.red, "flex flex-col gap-1.5 bg-brand-yellow p-5 text-brand-brown")}>
      <span className={eyebrowClass}>Visítanos</span>
      {shop.openingHours ? <span className="text-2xl leading-tight font-extrabold tracking-tight">{shop.openingHours}</span> : null}
      {shop.address ? <span className="text-sm font-semibold">{shop.address}</span> : null}
      <Link href="/#contacto" className="mt-2 inline-flex items-center gap-2 self-start rounded-md font-extrabold underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
        Contacto
        <ArrowRight className="size-5" strokeWidth={3} aria-hidden />
      </Link>
    </div>
  );
}

/** Placeholder while the database answers. */
function CartaSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-10 lg:flex-row">
      <span className="sr-only">Cargando…</span>
      <Skeleton className="h-64 rounded-[30px] lg:w-72" />
      <div className="grid flex-1 gap-7 md:grid-cols-2 xl:grid-cols-3">
        <Skeleton className="h-80 rounded-[30px] md:col-span-2" />
        <Skeleton className="h-80 rounded-[30px]" />
        <Skeleton className="h-80 rounded-[30px]" />
      </div>
    </div>
  );
}
