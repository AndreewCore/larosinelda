import type { Metadata } from "next";
import { connection } from "next/server";
import Link from "next/link";
import { Suspense } from "react";
import { AnimatedBrandLogo } from "@/components/brand/interaction/animated-logo";
import { drawerLinkClass } from "@/components/brand/interaction/drawer-styles";
import { NavDrawer } from "@/components/brand/interaction/nav-drawer";
import { ContactSection, DEMO_NOTICE, MenuSectionList, PromotionsSection, SiteHero } from "@/components/site/site-sections";
import { Skeleton } from "@/components/ui/skeleton";
import { buildIceCreamShopJsonLd, serializeJsonLd } from "@/modules/site/domain/shop-info";
import { getContainer } from "@/shared/container";
import { resolveSiteUrl } from "@/shared/seo";

export const metadata: Metadata = { alternates: { canonical: "/" } };

/** Sections of the page reachable from the header (both always render). */
const SITE_SECTIONS = [
  { href: "#carta", label: "Carta" },
  { href: "#contacto", label: "Contacto" },
] as const;

/**
 * Public promotional site (M8), no login. The frame is static; everything the
 * shop edits (information, menu, prices, promotions) is read from the
 * database on each request, so a change in the panel shows on the next visit.
 */
export default function Home() {
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className="border-b border-brand-beige">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Link href="/" className="rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
            <AnimatedBrandLogo width={72} />
          </Link>
          <nav aria-label="Secciones" className="hidden sm:block">
            <ul className="flex gap-4 text-base font-semibold">
              {SITE_SECTIONS.map((s) => (
                <li key={s.href}>
                  <a href={s.href} className="rounded-md px-2 py-2 outline-none hover:text-brand-red focus-visible:ring-3 focus-visible:ring-ring/50">
                    {s.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          {/* Phones: the animated side menu (Vibe Pack, D-032). */}
          <NavDrawer title="Menú" triggerClassName="sm:hidden">
            <nav aria-label="Secciones">
              <ul className="flex flex-col gap-1">
                {SITE_SECTIONS.map((s) => (
                  <li key={s.href}>
                    <a href={s.href} className={drawerLinkClass(false)}>
                      {s.label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          </NavDrawer>
        </div>
      </header>
      <main className="flex-1">
        <Suspense fallback={<SiteSkeleton />}>
          <SiteContent />
        </Suspense>
      </main>
      <footer className="border-t border-brand-beige">
        <p data-testid="demo-notice" className="mx-auto w-full max-w-6xl px-4 py-5 text-sm text-muted-foreground sm:px-6">
          {DEMO_NOTICE}
        </p>
      </footer>
    </div>
  );
}

/** Reads the site at request time and renders its sections, plus the IceCreamShop JSON-LD. */
async function SiteContent() {
  await connection(); // never prerendered: prices and promotions must be current
  const { shop, menu, promotions } = await getContainer().site.publicSite();
  const jsonLd = buildIceCreamShopJsonLd(shop, resolveSiteUrl(process.env).href);
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }} />
      <SiteHero shop={shop} />
      <PromotionsSection promotions={promotions} />
      <MenuSectionList menu={menu} />
      <ContactSection shop={shop} />
    </>
  );
}

/** Placeholder while the database answers. */
function SiteSkeleton() {
  return (
    <div aria-busy="true" className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6">
      <span className="sr-only">Cargando…</span>
      <Skeleton className="h-14 w-2/3" />
      <Skeleton className="mt-4 h-6 w-1/2" />
      <Skeleton className="mt-10 aspect-[1600/609] w-full rounded-2xl" />
    </div>
  );
}
