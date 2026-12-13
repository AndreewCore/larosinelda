import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { BuilderSection } from "@/components/site/builder/builder-section";
import { ChocolateDrip } from "@/components/site/decor";
import { HomeHero, MenuTeaser, PresentationSection, PromotionsAndContact, TodayBento } from "@/components/site/home-sections";
import { SiteBand, SiteBandFrame, SiteFooter, SiteHeader } from "@/components/site/site-chrome";
import { containerClass } from "@/components/site/site-styles";
import { Skeleton } from "@/components/ui/skeleton";
import { pickHighlights } from "@/modules/site/domain/menu";
import { buildIceCreamShopJsonLd, serializeJsonLd } from "@/modules/site/domain/shop-info";
import { cn } from "@/lib/utils";
import { getContainer } from "@/shared/container";
import { resolveSiteUrl } from "@/shared/seo";

export const metadata: Metadata = { alternates: { canonical: "/" } };

/** Products with a photo on the home page: three in the bento, four in the teaser. */
const BENTO_PHOTOS = 3;
const TEASER_PHOTOS = 4;

/**
 * Public promotional site (M8), no login. The frame is static; everything the
 * shop edits (information, links, hero product, menu, prices, promotions, video) is read
 * from the database on each request, so a change in the panel shows on the
 * next visit. Look: «bold warm» redesign (D-035); the ice cream builder is a
 * section right after the hero (D-039).
 */
export default function Home() {
  return (
    <div className="flex min-h-full flex-1 flex-col bg-brand-white text-brand-brown">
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
  const photos = pickHighlights(menu, BENTO_PHOTOS + TEASER_PHOTOS, featured?.id ?? null);
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }} />
      <HomeHero shop={shop} featured={featured} />
      <BuilderSection menu={builderMenu} />
      <ChocolateDrip belowClassName="bg-brand-beige" />
      <TodayBento shop={shop} menu={menu} highlights={photos.slice(0, BENTO_PHOTOS)} />
      <PresentationSection shop={shop} video={video} />
      <MenuTeaser products={photos.slice(BENTO_PHOTOS)} />
      <PromotionsAndContact shop={shop} promotions={promotions} />
    </>
  );
}

/** Placeholder while the database answers, shaped like the hero. */
function HomeSkeleton() {
  return (
    <div aria-busy="true" className={cn(containerClass, "grid gap-10 py-10 lg:grid-cols-2")}>
      <span className="sr-only">Cargando…</span>
      <Skeleton className="aspect-[4/4.6] w-full rounded-[36px]" />
      <div className="space-y-5">
        <Skeleton className="h-5 w-2/3" />
        <Skeleton className="h-20 w-3/4" />
        <Skeleton className="h-10 w-1/2" />
      </div>
    </div>
  );
}
