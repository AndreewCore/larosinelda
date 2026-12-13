import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { connection } from "next/server";
import { cache, Suspense, type ReactNode } from "react";
import { AnimatedBrandLogo } from "@/components/brand/interaction/animated-logo";
import { drawerLinkClass } from "@/components/brand/interaction/drawer-styles";
import { NavDrawer } from "@/components/brand/interaction/nav-drawer";
import { cn } from "@/lib/utils";
import { getContainer } from "@/shared/container";
import { containerClass, eyebrowClass, pillButtonClass } from "./site-styles";
import { externalLinkProps, NEW_TAB, socialNetworks, WhatsAppButton } from "./social-links";

/** Notice required on every public page: the site and its prices are a demo (D-021, D-031). */
export const DEMO_NOTICE = "Sitio de demostración (VibeThon 2026). Precios ilustrativos";

export type SitePage = "inicio" | "carta" | "arma";

/**
 * Links of the public site; the two sections live on the home page. The
 * builder is in the drawer and the footer but not in the desktop capsule,
 * where the header's red button already leads to it (D-038).
 */
const SITE_LINKS = [
  { href: "/", label: "Inicio", page: "inicio", bar: true },
  { href: "/carta", label: "Carta", page: "carta", bar: true },
  { href: "/arma-tu-helado", label: "Arma tu helado", page: "arma", bar: false },
  { href: "/#promociones", label: "Promociones", page: null, bar: true },
  { href: "/#contacto", label: "Contacto", page: null, bar: true },
] as const;

/**
 * shop_info once per request: the band, the header, the page and the footer
 * all read it, and they should agree with each other.
 */
export const shopInfoForRequest = cache(async () => {
  await connection();
  return getContainer().site.getShopInfo();
});

/**
 * Yellow band above the header with the shop's city and hours, read from
 * shop_info like everything commercial (M8). Renders inside a <Suspense>
 * whose fallback is the empty band, so the header never moves.
 */
export async function SiteBand() {
  const shop = await shopInfoForRequest();
  const items = [shop.city ? `Hecho cada día en ${shop.city}` : null, shop.openingHours].filter((v): v is string => v !== null);
  return <SiteBandFrame>{items.length > 0 ? items.join(" · ") : shop.name}</SiteBandFrame>;
}

/** The band's frame, also used empty as the loading state. */
export function SiteBandFrame({ children }: { children?: ReactNode }) {
  return (
    <div data-testid="site-band" className={cn("min-h-[43px] border-b-3 border-brand-brown bg-brand-yellow px-4 py-2.5 text-center text-brand-brown", eyebrowClass, "max-sm:tracking-[0.08em]")}>
      {children}
    </div>
  );
}

/**
 * Header of the public site: the animated logo, the section links in a
 * capsule (desktop) or the sky-blue menu button that opens the side drawer
 * (phones and tablets, Vibe Pack D-032), and the red call to the ice cream
 * builder (D-038; to the menu on the builder itself).
 */
export function SiteHeader({ current }: { current: SitePage }) {
  return (
    <header className={cn(containerClass, "flex items-center justify-between gap-4 py-4")}>
      <div className="flex items-center gap-3 sm:gap-4">
        <NavDrawer
          title="Menú"
          triggerClassName="size-[52px] shrink-0 border-3 border-brand-brown bg-brand-sky text-brand-brown hover:bg-brand-sky/80 lg:hidden"
        >
          <nav aria-label="Secciones">
            <ul className="flex flex-col gap-1">
              {SITE_LINKS.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} aria-current={link.page === current ? "page" : undefined} className={drawerLinkClass(link.page === current)}>
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </NavDrawer>
        <Link href="/" className="rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
          <AnimatedBrandLogo width={64} />
        </Link>
      </div>
      <nav aria-label="Secciones" className="hidden lg:block">
        <ul className="flex gap-1 rounded-full border-3 border-brand-brown p-1 font-heading text-[15px] font-extrabold">
          {SITE_LINKS.filter((link) => link.bar).map((link) => {
            const active = link.page === current;
            return (
              <li key={link.href}>
                <Link
                  href={link.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex h-10 items-center rounded-full px-5 outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                    active ? "bg-brand-brown text-brand-white" : "text-brand-brown hover:bg-muted",
                  )}
                >
                  {link.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="flex items-center gap-3">
        <Suspense fallback={null}>
          <HeaderWhatsApp />
        </Suspense>
        {current === "arma" ? (
          <Link href="/carta" className={cn(pillButtonClass("red", "brown"), "hidden sm:inline-flex")}>
            Ver la carta
            <ArrowRight className="size-5" strokeWidth={3} aria-hidden />
          </Link>
        ) : (
          <Link href="/arma-tu-helado" data-testid="header-builder" className={cn(pillButtonClass("red", "brown"), "hidden sm:inline-flex")}>
            Arma tu helado
            <ArrowRight className="size-5" strokeWidth={3} aria-hidden />
          </Link>
        )}
      </div>
    </header>
  );
}

/** The header's WhatsApp button (D-037), read from shop_info; nothing when the panel clears it. */
async function HeaderWhatsApp() {
  const shop = await shopInfoForRequest();
  return shop.whatsappUrl ? <WhatsAppButton url={shop.whatsappUrl} compact testId="header-whatsapp" /> : null;
}

/** The footer's network icons (D-037): Facebook and Instagram from shop_info, white on brown. */
async function FooterSocials() {
  const networks = socialNetworks(await shopInfoForRequest());
  if (networks.length === 0) return null;
  return (
    <ul aria-label="Redes sociales" className="flex gap-3">
      {networks.map(({ key, name, url, Icon }) => (
        <li key={key}>
          <a
            href={url}
            {...externalLinkProps}
            data-testid={`footer-${key}`}
            className="flex size-12 items-center justify-center rounded-full border-3 border-brand-white font-heading text-sm font-extrabold text-brand-white outline-none hover:bg-brand-white hover:text-brand-brown focus-visible:ring-3 focus-visible:ring-brand-yellow"
          >
            {Icon ? <Icon className="size-6" /> : <span aria-hidden>{name.slice(0, 2)}</span>}
            <span className="sr-only">
              {name} {NEW_TAB}
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}

/** Brown footer: what the shop is, quick links, the shop's networks and the demo notice. */
export function SiteFooter() {
  return (
    <footer className="bg-brand-brown text-brand-beige">
      <div className={cn(containerClass, "flex flex-col gap-4 py-9 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between")}>
        <span className={cn(eyebrowClass, "text-brand-sky")}>Heladería · Frutería · Cafetería</span>
        <nav aria-label="Pie de página">
          <ul className="flex flex-wrap gap-x-5 gap-y-2 font-heading text-sm font-bold">
            {SITE_LINKS.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className="rounded-sm text-brand-white underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-brand-yellow">
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <Suspense fallback={null}>
          <FooterSocials />
        </Suspense>
        <p data-testid="demo-notice" className="text-sm">
          {DEMO_NOTICE}
        </p>
      </div>
    </footer>
  );
}
