import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { BuilderSection } from "@/components/site/builder/builder-section";
import { HomeHero, MenuTeaser, PromotionsSection } from "@/components/site/home-sections";
import { SiteBand, SiteBandFrame, SiteFooter, SiteHeader } from "@/components/site/site-chrome";
import { skyAfternoonBgClass } from "@/components/site/site-styles";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { pickHighlights, promotionPictures } from "@/modules/site/domain/menu";
import { buildIceCreamShopJsonLd, serializeJsonLd } from "@/modules/site/domain/shop-info";
import { getContainer } from "@/shared/container";
import { resolveSiteUrl } from "@/shared/seo";

export const metadata: Metadata = { alternates: { canonical: "/" } };

/** Products in «La carta en cuatro bocados». */
const TEASER_SIZE = 4;

/**
 * Public promotional site (M8), no login. The frame is static; everything the
 * shop edits (information, links, hero product, menu, prices, promotions, video) is read
 * from the database on each request, so a change in the panel shows on the
 * next visit. Look: «bold warm» redesign (D-035). Order (D-039): the video
 * hero, the ice cream builder, the live promotions and the menu teaser; the
 * contact is in the footer.
 */
export default function Home() {
  return (
    <div data-testid="public-page" className={cn("relative isolate flex min-h-full flex-1 flex-col text-brand-brown", skyAfternoonBgClass)}>
      {/* «Desde 1988» watermark over the sky, behind every section (decorative). */}
      <div aria-hidden data-testid="since-1988" className="since-1988-backdrop pointer-events-none absolute inset-0 -z-10" />
      <Suspense fallback={<SiteBandFrame />}>
        <SiteBand />
      </Suspense>
      <SiteHeader current="inicio" />
      <main className="flex-1">
        <Suspense fallback={<HomeSkeleton />}>
          <HomeContent />
        </Suspense>
      </main>
      <SiteFooter />
    </div>
  );
}

/** Reads the site at request time and renders its sections, plus the IceCreamShop JSON-LD. */
async function HomeContent() {
  await connection(); // never prerendered: prices and promotions must be current
  const site = getContainer().site;
  const [{ shop, menu, promotions, featured, video }, builderMenu] = await Promise.all([site.publicSite(), site.builderMenu()]);
  const jsonLd = buildIceCreamShopJsonLd(shop, resolveSiteUrl(process.env).href);
  // D-039: with live promotions, the featured product leads the teaser; without, it stands in the promotions.
  const pictures = promotionPictures(promotions, menu, featured?.id ?? null);
  const featuredInTeaser = featured !== null && promotions.length > 0;
  const used = new Set(pictures);
  const highlights = pickHighlights(menu, Infinity, featured?.id ?? null).filter((p) => !used.has(p.imageUrl));
  const teaser = [...(featuredInTeaser ? [featured] : []), ...highlights].slice(0, TEASER_SIZE);
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }} />
      <HomeHero shop={shop} video={video} />
      <BuilderSection menu={builderMenu} />
      <PromotionsSection promotions={promotions} pictures={pictures} featured={featured} />
      <MenuTeaser products={teaser} featuredId={featuredInTeaser ? featured.id : null} />
    </>
  );
}

/** Placeholder while the database answers, shaped like the hero. */
function HomeSkeleton() {
  return (
    <div aria-busy="true" className="flex min-h-[min(78svh,760px)] flex-col items-center justify-center gap-6 bg-brand-brown">
      <span className="sr-only">Cargando…</span>
      <Skeleton className="h-20 w-3/4 max-w-xl bg-brand-brown-light" />
      <Skeleton className="h-10 w-1/2 max-w-md bg-brand-brown-light" />
    </div>
  );
}
