import Image from "next/image";
import { Clock, ExternalLink, MapPin, MessageCircle, Phone, Mail } from "lucide-react";
import { ProductImage } from "@/components/catalog/product-image";
import type { PublicPromotion } from "@/modules/promotions/domain/promotion";
import type { MenuSection } from "@/modules/site/domain/menu";
import { telHref, whatsappHref, type ShopInfo } from "@/modules/site/domain/shop-info";
import { Money } from "@/shared/money";

/** Notice required on every public page: the site and its prices are a demo (D-021, D-031). */
export const DEMO_NOTICE = "Sitio de demostración (VibeThon 2026). Precios ilustrativos";

const untilDay = new Intl.DateTimeFormat("es-EC", { day: "numeric", month: "long", timeZone: "America/Guayaquil" });

/** Opening block: name, tagline, the two facts a visitor looks for first, and the cover banner. */
export function SiteHero({ shop }: { shop: ShopInfo }) {
  return (
    <section aria-labelledby="site-title" className="mx-auto w-full max-w-6xl px-4 pt-8 pb-2 sm:px-6 sm:pt-12">
      <h1 id="site-title" className="text-4xl font-extrabold tracking-tight text-balance sm:text-6xl">
        {shop.name}
      </h1>
      {shop.tagline ? <p className="mt-3 max-w-[38ch] text-lg text-balance sm:text-2xl">{shop.tagline}</p> : null}
      {shop.openingHours || shop.address ? (
        <ul className="mt-6 flex flex-col gap-2 text-base sm:flex-row sm:flex-wrap sm:gap-x-8">
          {shop.openingHours ? (
            <li className="flex items-start gap-2">
              <Clock className="mt-0.5 size-5 shrink-0 text-brand-red" aria-hidden />
              <span>{shop.openingHours}</span>
            </li>
          ) : null}
          {shop.address ? (
            <li className="flex items-start gap-2">
              <MapPin className="mt-0.5 size-5 shrink-0 text-brand-red" aria-hidden />
              <span>{shop.address}</span>
            </li>
          ) : null}
        </ul>
      ) : null}
      <div className="mt-6 flex flex-wrap gap-3">
        <a href="#carta" className="inline-flex h-11 items-center rounded-full bg-brand-red px-6 text-base font-semibold text-brand-white outline-none hover:bg-brand-red/90 focus-visible:ring-3 focus-visible:ring-ring/50">
          Ver la carta
        </a>
        {shop.phone ? (
          <a href={telHref(shop.phone)} className="inline-flex h-11 items-center gap-2 rounded-full border-2 border-brand-brown px-6 text-base font-semibold outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50">
            <Phone className="size-4" aria-hidden />
            Llamar
          </a>
        ) : null}
      </div>
      {shop.heroImageUrl ? (
        <div className="relative mt-10 aspect-[1600/609] w-full">
          <Image src={shop.heroImageUrl} alt={`Productos de ${shop.name}`} fill priority sizes="(max-width: 1152px) 100vw, 1152px" unoptimized className="object-contain" />
          {/* The cover's loose fruits, drawn on the same canvas as the seeded hero; pure decoration. */}
          <Image src="/brand/decor/frutas.webp" alt="" aria-hidden fill sizes="(max-width: 1152px) 100vw, 1152px" unoptimized className="pointer-events-none object-contain" />
        </div>
      ) : null}
    </section>
  );
}

/** Live promotions on the sky band; the section does not render when there are none. */
export function PromotionsSection({ promotions }: { promotions: PublicPromotion[] }) {
  if (promotions.length === 0) return null;
  return (
    <section id="promociones" aria-labelledby="promociones-title" className="bg-brand-sky/35 py-12">
      <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
        <h2 id="promociones-title" className="text-3xl font-bold tracking-tight">Promociones</h2>
        <ul className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {promotions.map((p) => (
            <li key={p.id} data-testid="site-promotion" data-promotion={p.title} className="flex min-w-0 flex-col overflow-hidden rounded-2xl bg-brand-white">
              {p.imageUrl ? (
                <div className="relative aspect-[4/5] w-full">
                  <Image src={p.imageUrl} alt={p.title} fill sizes="(max-width: 640px) 100vw, 360px" unoptimized className="object-cover" />
                </div>
              ) : null}
              <div className="flex flex-1 flex-col gap-2 p-5">
                <h3 className="text-xl font-bold">{p.title}</h3>
                {p.description ? <p className="text-base">{p.description}</p> : null}
                {p.endsAt !== null ? <p className="mt-auto pt-2 text-sm font-semibold">Hasta el {untilDay.format(p.endsAt)}</p> : null}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** The menu: one block per category, each product with its photo, description and price. */
export function MenuSectionList({ menu }: { menu: MenuSection[] }) {
  return (
    <section id="carta" aria-labelledby="carta-title" className="mx-auto w-full max-w-6xl scroll-mt-4 px-4 py-12 sm:px-6">
      <h2 id="carta-title" className="text-3xl font-bold tracking-tight">Carta</h2>
      {menu.length === 0 ? (
        <p className="mt-4 text-base">La carta se está actualizando. Pregunta por los productos del día en el local.</p>
      ) : (
        <>
          <nav aria-label="Categorías de la carta" className="mt-5 -mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
            <ul className="flex gap-2 pb-1 sm:flex-wrap">
              {menu.map((s) => (
                <li key={s.categoryId} className="shrink-0">
                  <a href={`#categoria-${s.categoryId}`} className="inline-flex h-10 items-center rounded-full bg-brand-beige px-4 text-sm font-semibold outline-none hover:bg-brand-yellow focus-visible:ring-3 focus-visible:ring-ring/50">
                    {s.categoryName}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <div className="mt-8 space-y-12">
            {menu.map((s) => (
              <section key={s.categoryId} id={`categoria-${s.categoryId}`} aria-labelledby={`categoria-${s.categoryId}-title`} className="scroll-mt-4">
                <h3 id={`categoria-${s.categoryId}-title`} className="border-b-2 border-brand-beige pb-2 text-2xl font-bold">
                  {s.categoryName}
                </h3>
                <ul className="mt-4 grid gap-x-10 gap-y-5 md:grid-cols-2">
                  {s.products.map((p) => (
                    <li key={p.id} data-testid="site-product" data-product={p.name} className="flex min-w-0 items-start gap-4">
                      <ProductImage src={p.imageUrl} alt={p.name} className="w-24 shrink-0 sm:w-28" sizes="112px" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-3">
                          <h4 className="min-w-0 text-lg leading-snug font-semibold">{p.name}</h4>
                          <span data-testid="site-price" className="shrink-0 rounded-md bg-brand-yellow px-2 py-0.5 text-base font-bold tabular-nums">
                            {Money.fromCents(p.priceCents).format()}
                          </span>
                        </div>
                        {p.description ? <p className="mt-1 text-sm text-muted-foreground">{p.description}</p> : null}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

type ContactRow = { key: string; icon: typeof Phone; label: string; value: string; href?: string; external?: boolean };

/** Contact details that exist; null fields are left out, and so is the section when nothing remains. */
export function ContactSection({ shop }: { shop: ShopInfo }) {
  const rows: ContactRow[] = [];
  if (shop.address) rows.push({ key: "address", icon: MapPin, label: "Dirección", value: shop.address });
  else if (shop.city) rows.push({ key: "city", icon: MapPin, label: "Ciudad", value: shop.city });
  if (shop.openingHours) rows.push({ key: "hours", icon: Clock, label: "Horario", value: shop.openingHours });
  if (shop.phone) rows.push({ key: "phone", icon: Phone, label: "Teléfono", value: shop.phone, href: telHref(shop.phone) });
  if (shop.whatsapp) rows.push({ key: "whatsapp", icon: MessageCircle, label: "WhatsApp", value: shop.whatsapp, href: whatsappHref(shop.whatsapp), external: true });
  if (shop.email) rows.push({ key: "email", icon: Mail, label: "Correo", value: shop.email, href: `mailto:${shop.email}` });
  const socials = [
    ["Facebook", shop.facebookUrl],
    ["Instagram", shop.instagramUrl],
    ["TikTok", shop.tiktokUrl],
  ].filter((entry): entry is [string, string] => entry[1] !== null);
  if (rows.length === 0 && socials.length === 0) return null;
  return (
    <section id="contacto" aria-labelledby="contacto-title" className="bg-muted py-12">
      <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
        <h2 id="contacto-title" className="text-3xl font-bold tracking-tight">Contacto</h2>
        <dl className="mt-6 grid gap-6 sm:grid-cols-2">
          {rows.map(({ key, icon: Icon, label, value, href, external }) => (
            // A <dl> group may only hold <dt>/<dd> (axe «dlitem»), so the icon lives in the term.
            <div key={key} data-testid={`contact-${key}`} className="min-w-0">
              <dt className="flex items-center gap-3 text-sm font-semibold">
                <Icon className="size-5 shrink-0 text-brand-red" aria-hidden />
                {label}
              </dt>
              <dd className="pl-8 text-lg break-words">
                  {href ? (
                    <a href={href} className="underline underline-offset-4 outline-none hover:text-brand-red focus-visible:ring-3 focus-visible:ring-ring/50" {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
                      {value}
                    </a>
                  ) : (
                    value
                  )}
              </dd>
            </div>
          ))}
        </dl>
        {socials.length > 0 ? (
          <ul className="mt-8 flex flex-wrap gap-3" aria-label="Redes sociales">
            {socials.map(([name, url]) => (
              <li key={name}>
                <a href={url} target="_blank" rel="noopener noreferrer" data-testid={`social-${name.toLowerCase()}`} className="inline-flex h-11 items-center gap-2 rounded-full border-2 border-brand-brown bg-brand-white px-5 text-base font-semibold outline-none hover:bg-brand-beige/40 focus-visible:ring-3 focus-visible:ring-ring/50">
                  {name}
                  <ExternalLink className="size-4" aria-hidden />
                  <span className="sr-only">(se abre en otra pestaña)</span>
                </a>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  );
}
