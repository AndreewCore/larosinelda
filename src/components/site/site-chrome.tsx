import Link from "next/link";
import { ArrowRight, ExternalLink, Phone } from "lucide-react";
import { connection } from "next/server";
import { cache, Suspense, type ReactNode } from "react";
import { AnimatedBrandLogo } from "@/components/brand/interaction/animated-logo";
import { drawerLinkClass } from "@/components/brand/interaction/drawer-styles";
import { NavDrawer } from "@/components/brand/interaction/nav-drawer";
import { cn } from "@/lib/utils";
import { mapsHref, SHOP_LOCATION, telHref } from "@/modules/site/domain/shop-info";
import { getContainer } from "@/shared/container";
import { containerClass, eyebrowClass, pillButtonClass } from "./site-styles";
import { ScrollToHash } from "./scroll-to-hash";
import { externalLinkProps, NEW_TAB, socialNetworks, WhatsAppFloat } from "./social-links";

/** Notice required on every public page: the site and its prices are a demo (D-021, D-031). */
export const DEMO_NOTICE = "Sitio de demostración (VibeThon 2026). Precios ilustrativos";

export type SitePage = "inicio" | "carta";

/**
 * Links of the public site; the builder and the promotions live on the home
 * page and the contact in the footer of every public page (D-039). The
 * builder is in the drawer and the footer but not in the desktop capsule,
 * where the header's red button already leads to it.
 */
const SITE_LINKS = [
  { href: "/", label: "Inicio", page: "inicio", bar: true },
  { href: "/carta", label: "Carta", page: "carta", bar: true },
  { href: "/#arma-tu-helado", label: "Arma tu helado", page: null, bar: false },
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

/**
 * The band's frame, also used empty as the loading state. An <aside> so its
 * text sits in a landmark (axe «region», D-044); it looks the same as before.
 */
export function SiteBandFrame({ children }: { children?: ReactNode }) {
  return (
    <aside aria-label="Horario" data-testid="site-band" className={cn("min-h-[43px] border-b-3 border-brand-brown bg-brand-yellow px-4 py-2.5 text-center text-brand-brown", eyebrowClass, "max-sm:tracking-[0.08em]")}>
      {children}
    </aside>
  );
}

/**
 * Header of the public site (D-039): a 1fr auto 1fr grid, so the section
 * capsule is truly centred whatever the widths of the logo and the button:
 * the logo (and, below lg, the sky-blue menu button that opens the side
 * drawer, Vibe Pack D-032) on the left, the capsule in the middle (lg and
 * up) and one large red call to the ice cream builder, with a yellow shadow,
 * on the right. White across the whole width with a 3 px brown rule below
 * (D-041), so it stands out from the sky background.
 */
export function SiteHeader({ current }: { current: SitePage }) {
  return (
    <header className="border-b-3 border-brand-brown bg-brand-white">
      <ScrollToHash />
      <div className={cn(containerClass, "grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-4 py-4")}>
        <div className="flex items-center gap-3 justify-self-start sm:gap-4">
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
        <nav aria-label="Secciones" className="hidden lg:block" data-testid="header-capsule">
          <ul className="flex gap-1 rounded-full border-3 border-brand-brown bg-brand-white p-1 font-heading text-[15px] font-extrabold">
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
        <Link
          href="/#arma-tu-helado"
          data-testid="header-builder"
          // One line always: between lg and xl the capsule leaves little room, so the button drops its arrow and some
          // padding there instead of wrapping (D-039).
          className={cn(
            pillButtonClass("red", "yellow"),
            "hidden min-h-14 justify-self-end px-7 text-lg whitespace-nowrap sm:inline-flex lg:max-xl:px-5 lg:max-xl:text-base",
          )}
        >
          Arma tu helado
          <ArrowRight className="size-5 shrink-0 lg:max-xl:hidden" strokeWidth={3} aria-hidden />
        </Link>
      </div>
    </header>
  );
}

/** The floating WhatsApp button (D-039), read from shop_info; nothing when the panel clears it. */
async function FloatingWhatsApp() {
  const shop = await shopInfoForRequest();
  return shop.whatsappUrl ? <WhatsAppFloat url={shop.whatsappUrl} /> : null;
}

/**
 * The footer's contact (D-039, formerly the home page's contact card): the
 * address, hours and phone that exist, «Cómo llegar», «Llamar», Facebook and
 * Instagram, read from shop_info; a null field is left out. It is the
 * target of «Contacto» on every public page.
 */
async function FooterContact() {
  const shop = await shopInfoForRequest();
  const rows: { key: string; label: string; value: string; href?: string }[] = [];
  if (shop.address) rows.push({ key: "address", label: "Dirección", value: shop.address });
  else if (shop.city) rows.push({ key: "city", label: "Ciudad", value: shop.city });
  if (shop.openingHours) rows.push({ key: "hours", label: "Horario", value: shop.openingHours });
  if (shop.phone) rows.push({ key: "phone", label: "Teléfono", value: shop.phone, href: telHref(shop.phone) });
  if (shop.email) rows.push({ key: "email", label: "Correo", value: shop.email, href: `mailto:${shop.email}` });
  const maps = mapsHref(shop);
  const networks = socialNetworks(shop);
  const linkClass = "rounded-sm text-brand-white underline underline-offset-4 outline-none hover:text-brand-yellow focus-visible:ring-3 focus-visible:ring-brand-yellow";
  return (
    <>
      {rows.length > 0 ? (
        <dl className="grid gap-x-5 gap-y-2.5 text-base sm:grid-cols-[auto_1fr]">
          {rows.map(({ key, label, value, href }) => (
            // A <dl> group may only hold <dt>/<dd> (axe «dlitem»).
            <div key={key} data-testid={`contact-${key}`} className="min-w-0 sm:col-span-2 sm:grid sm:grid-cols-subgrid">
              <dt className="font-heading font-extrabold text-brand-white">{label}</dt>
              <dd className="break-words">
                {href ? (
                  <a href={href} className={linkClass}>
                    {value}
                  </a>
                ) : (
                  value
                )}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {maps || shop.phone ? (
        <div className="flex flex-wrap gap-3">
          {maps ? (
            <a href={maps} {...externalLinkProps} className={cn(pillButtonClass("yellow"), "min-h-11 px-5 text-sm")}>
              Cómo llegar
              <ExternalLink className="size-4" aria-hidden />
              <span className="sr-only">{NEW_TAB}</span>
            </a>
          ) : null}
          {shop.phone ? (
            <a href={telHref(shop.phone)} className={cn(pillButtonClass("white"), "min-h-11 px-5 text-sm")}>
              <Phone className="size-4" aria-hidden />
              Llamar
            </a>
          ) : null}
        </div>
      ) : null}
      {networks.length > 0 ? (
        <ul aria-label="Redes sociales" className="flex flex-wrap gap-3">
          {networks.map(({ key, name, url, Icon }) => (
            <li key={key}>
              <a
                href={url}
                {...externalLinkProps}
                data-testid={`footer-${key}`}
                className="flex min-h-11 items-center gap-2 rounded-full border-3 border-brand-white px-4 font-heading text-sm font-extrabold text-brand-white outline-none hover:bg-brand-white hover:text-brand-brown focus-visible:ring-3 focus-visible:ring-brand-yellow"
              >
                {Icon ? <Icon className="size-5" /> : null}
                {name}
                <span className="sr-only">{NEW_TAB}</span>
              </a>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

/** The shop's name and own presentation in the footer's brand column, from shop_info. */
async function FooterBrand() {
  const shop = await shopInfoForRequest();
  return (
    <>
      <p className="font-heading text-4xl font-extrabold text-brand-white">{shop.name}</p>
      {shop.about ? <p className="max-w-[52ch] text-base leading-relaxed">{shop.about}</p> : null}
    </>
  );
}

/**
 * Brown footer of every public page (D-039) with white text and yellow
 * eyebrows (D-041, both AA on brown): the brand and the site's links on the left, the shop's contact on the right (id «contacto»), and the demo
 * notice centred across the whole width below. It also places the floating
 * WhatsApp button.
 */
export function SiteFooter() {
  return (
    <footer className="bg-brand-brown text-brand-white">
      <div className={cn(containerClass, "grid gap-10 pt-12 pb-8 lg:grid-cols-2 lg:gap-16")}>
        <div className="flex flex-col gap-5">
          <span className={cn(eyebrowClass, "text-brand-yellow")}>Heladería · Frutería · Cafetería</span>
          <Suspense fallback={null}>
            <FooterBrand />
          </Suspense>
          <nav aria-label="Pie de página">
            <ul className="flex flex-wrap gap-x-5 gap-y-2 font-heading text-base font-bold">
              {SITE_LINKS.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className="rounded-sm text-brand-white underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-brand-yellow">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <section id="contacto" aria-labelledby="contacto-title" className="flex scroll-mt-4 flex-col gap-5">
          <div>
            <p className={cn(eyebrowClass, "text-brand-yellow")}>Visítanos</p>
            <h2 id="contacto-title" className="mt-1 text-3xl font-extrabold tracking-tight text-brand-white">
              Contacto
            </h2>
          </div>
          <Suspense fallback={null}>
            <FooterContact />
          </Suspense>
        </section>
      </div>
      {/* The shop on the map, at the very end of every public page. */}
      <div className={cn(containerClass, "pb-10")}>
        <iframe
          data-testid="shop-map"
          title="Mapa de Google con la ubicación de La Rosinelda en Ibarra"
          src={SHOP_LOCATION.embedUrl}
          loading="lazy"
          referrerPolicy="no-referrer-when-downgrade"
          className="block h-72 w-full rounded-[28px] border-3 border-brand-white bg-brand-brown-light sm:h-96"
        />
      </div>
      <div className="border-t-3 border-brand-brown-light">
        <p data-testid="demo-notice" className={cn(containerClass, "py-5 text-center text-sm")}>
          {DEMO_NOTICE}
        </p>
      </div>
      <Suspense fallback={null}>
        <FloatingWhatsApp />
      </Suspense>
    </footer>
  );
}
