import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ExternalLink, Phone } from "lucide-react";
import { ProductImage } from "@/components/catalog/product-image";
import { cn } from "@/lib/utils";
import type { PublicPromotion } from "@/modules/promotions/domain/promotion";
import type { FeaturedProduct, MenuSection } from "@/modules/site/domain/menu";
import { hasContact, telHref, type ShopInfo, type SiteVideo } from "@/modules/site/domain/shop-info";
import { Money } from "@/shared/money";
import { Fruit } from "./decor";
import { PresentationVideo } from "./presentation-video";
import { cardClass, containerClass, eyebrowClass, pillButtonClass, pricePillClass, shadow, tagClass } from "./site-styles";
import { externalLinkProps, NEW_TAB, socialNetworks, WhatsAppButton } from "./social-links";

const untilDay = new Intl.DateTimeFormat("es-EC", { day: "numeric", month: "long", timeZone: "America/Guayaquil" });
const price = (cents: number) => Money.fromCents(cents).format();
const arrow = <ArrowRight className="size-5 shrink-0" strokeWidth={3} aria-hidden />;

/** The brand's four promises, from the Vibe Pack's original branding. */
const PROMISES = [
  { label: "100 % natural", tone: "white" },
  { label: "Artesanal", tone: "yellow" },
  { label: "Calidad", tone: "white" },
  { label: "Nutritivos", tone: "beige" },
] as const;

/** Google Maps search for the shop's address: derived from shop_info, never typed in the code. */
function mapsHref(shop: ShopInfo): string | null {
  const query = [shop.address, shop.address?.includes(shop.city ?? "") ? null : shop.city].filter(Boolean).join(", ");
  return query ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}` : null;
}

/** The shop's name with its last word on the red pill of the design. */
function PillName({ name }: { name: string }) {
  const words = name.split(" ");
  const last = words.pop()!;
  return (
    <>
      {words.length > 0 ? <span className="font-light">{words.join(" ")} </span> : null}
      <span className="inline-block rounded-full border-3 border-brand-brown bg-brand-red px-4 pb-1 font-extrabold text-brand-white sm:px-6 sm:pb-2">{last}</span>
    </>
  );
}

/**
 * Opening block: the clean hero photo with the featured product's name and
 * live price, the loose fruits on its edges (never over text), the shop's
 * name and tagline, the brand promises and the two ways forward.
 */
export function HomeHero({ shop, featured }: { shop: ShopInfo; featured: FeaturedProduct | null }) {
  const withContact = hasContact(shop);
  return (
    <section aria-labelledby="site-title" className="overflow-x-clip">
      <div className={cn(containerClass, "grid items-center gap-10 pt-6 pb-16 sm:pt-10 lg:grid-cols-2 lg:gap-12 lg:pb-22")}>
        {shop.heroImageUrl ? (
          <figure className="relative mx-2 sm:mx-6 lg:mx-0">
            <div className={cn("relative aspect-[4/4.6] overflow-hidden rounded-[36px] border-3 border-brand-brown sm:aspect-[4/3.6] lg:aspect-[4/4.6]", shadow.redLarge)}>
              <Image src={shop.heroImageUrl} alt={featured ? featured.name : `Productos de ${shop.name}`} fill preload fetchPriority="high" sizes="(max-width: 1024px) 100vw, 640px" unoptimized className="object-cover" />
            </div>
            {featured ? (
              <figcaption
                data-testid="hero-product"
                data-product={featured.name}
                className="absolute bottom-4 left-4 flex max-w-[calc(100%-2rem)] items-center gap-3 rounded-full border-3 border-brand-brown bg-brand-white py-1.5 pr-1.5 pl-5 sm:bottom-6 sm:left-6"
              >
                <span className="min-w-0 truncate text-lg font-extrabold sm:text-xl">{featured.name}</span>
                <span data-testid="hero-price" className={cn(pricePillClass, "text-lg sm:text-xl")}>
                  {price(featured.priceCents)}
                </span>
              </figcaption>
            ) : null}
            {/* Fruits sit on the photo's edges, away from the label at the bottom left. */}
            <Fruit name="strawberry" width={64} className="-top-8 -left-5 sm:-top-9 sm:-left-8" />
            <Fruit name="raspberry" width={66} className="top-[38%] -right-5 sm:-right-7" />
            <Fruit name="kiwi" width={58} className="-top-6 right-[18%] hidden sm:block" />
            <Fruit name="cherry" width={36} className="bottom-[34%] -left-4 hidden sm:block sm:-left-6" />
          </figure>
        ) : null}
        <div className={cn("flex min-w-0 flex-col gap-6", !shop.heroImageUrl && "lg:col-span-2")}>
          {shop.tagline ? <p className={eyebrowClass}>{shop.tagline}</p> : null}
          <h1 id="site-title" className="text-5xl leading-[1.08] tracking-tight text-balance sm:text-7xl">
            <PillName name={shop.name} />
          </h1>
          <p className="text-3xl leading-tight font-light tracking-tight sm:text-4xl">
            Cada copa, <b className="font-extrabold">una fiestita</b>.
          </p>
          {shop.about ? <p className="max-w-[56ch] text-lg leading-relaxed">{shop.about}</p> : null}
          <ul aria-label="Lo que nos define" className="flex flex-wrap gap-2.5">
            {PROMISES.map((p) => (
              <li key={p.label} className={tagClass(p.tone)}>
                {p.label}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-4">
            <Link href="/#arma-tu-helado" data-testid="hero-builder" className={pillButtonClass("red", "brown")}>
              Arma tu helado {arrow}
            </Link>
            <Link href="/carta" className={pillButtonClass("yellow", "brown")}>
              Ver la carta {arrow}
            </Link>
            {withContact ? (
              <a href="#contacto" className={pillButtonClass("white", "red")}>
                Cómo llegar {arrow}
              </a>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}

/** A product photo filling its bento cell, named with its price on a white label. */
function ProductTile({ product, className, sizes, shadowTone }: { product: FeaturedProduct; className?: string; sizes: string; shadowTone: "brown" | "red" }) {
  return (
    <figure
      data-testid="home-product"
      data-product={product.name}
      className={cn("relative m-0 min-h-60 overflow-hidden rounded-[36px] border-3 border-brand-brown bg-brand-white", shadow[shadowTone], className)}
    >
      {product.imageUrl ? <Image src={product.imageUrl} alt={product.name} fill sizes={sizes} unoptimized className="object-cover" /> : null}
      <figcaption className="absolute right-4 bottom-4 left-4 flex items-center justify-between gap-3 rounded-[24px] border-3 border-brand-brown bg-brand-white py-2 pr-2 pl-4">
        <span className="min-w-0 text-lg leading-tight font-extrabold">{product.name}</span>
        <span data-testid="home-price" className={pricePillClass}>
          {price(product.priceCents)}
        </span>
      </figcaption>
    </figure>
  );
}

/**
 * «Hoy en la casa»: a bento on beige with the way into the ice cream builder
 * (D-038), three product photos, the full menu with its size and today's
 * hours. Every value comes from the database; a missing one removes its tile.
 */
export function TodayBento({ shop, menu, highlights }: { shop: ShopInfo; menu: MenuSection[]; highlights: FeaturedProduct[] }) {
  const productCount = menu.reduce((n, s) => n + s.products.length, 0);
  const [first, second, third] = highlights;
  const maps = mapsHref(shop);
  return (
    <section aria-labelledby="today-title" className="border-b-3 border-brand-brown bg-brand-beige text-brand-brown">
      <div className={cn(containerClass, "pt-10 pb-16 sm:pt-14 sm:pb-20")}>
        <h2 id="today-title" className="mb-7 text-4xl font-light tracking-tight sm:text-6xl">
          Hoy <b className="font-extrabold">en la casa</b>
        </h2>
        <div className="grid gap-6 sm:gap-7 lg:grid-cols-3 lg:grid-rows-[repeat(3,260px)]">
          <Link
            href="/#arma-tu-helado"
            data-testid="bento-builder"
            className={cn(
              cardClass,
              shadow.brown,
              "relative flex min-h-60 flex-col gap-1.5 overflow-hidden rounded-[36px] bg-brand-yellow p-6 pr-28 text-brand-brown outline-none focus-visible:ring-3 focus-visible:ring-ring/50 sm:px-7 sm:pr-32",
            )}
          >
            <span className={eyebrowClass}>Paso a paso</span>
            <span className="mt-1 text-4xl leading-none font-light tracking-tight">
              Arma tu <b className="font-extrabold">helado</b>
            </span>
            <span className="text-base font-semibold">Base, sabores y toppings, con el precio a la vista.</span>
            <span className="mt-auto inline-flex items-center gap-2 font-extrabold underline underline-offset-4">Empezar {arrow}</span>
            <Image src="/brand/builder/cono-2.webp" alt="" width={305} height={838} unoptimized className="pointer-events-none absolute -right-2 -bottom-6 h-[115%] w-auto" />
          </Link>
          {first ? <ProductTile product={first} className="lg:col-span-2" sizes="(max-width: 1024px) 100vw, 860px" shadowTone="red" /> : null}
          <Link
            href="/carta"
            className={cn(
              cardClass,
              shadow.red,
              "group flex flex-col justify-between gap-6 rounded-[36px] bg-brand-brown p-7 text-brand-white outline-none focus-visible:ring-3 focus-visible:ring-brand-yellow sm:p-8 lg:col-span-2",
            )}
          >
            <span>
              <span className={cn(eyebrowClass, "text-brand-yellow")}>Precios sin IVA</span>
              <span className="mt-2 block text-3xl font-light tracking-tight sm:text-5xl">
                Toda la <b className="font-extrabold">carta</b>
              </span>
              <span className="mt-2 block text-lg font-bold">
                {productCount} productos en {menu.length} categorías
              </span>
            </span>
            <span className="flex flex-wrap items-center gap-2.5 font-extrabold">
              {menu.slice(0, 3).map((s) => (
                <span key={s.categoryId} className="rounded-full bg-brand-white px-4 py-2 text-brand-brown">
                  {s.categoryName}
                </span>
              ))}
              <span className="ml-auto inline-flex items-center gap-2 rounded-full bg-brand-yellow px-4 py-2 text-brand-brown">Ver la carta {arrow}</span>
            </span>
          </Link>
          {second ? <ProductTile product={second} className="lg:row-span-2" sizes="(max-width: 1024px) 100vw, 430px" shadowTone="brown" /> : null}
          {shop.openingHours || shop.address ? (
            <div className={cn(cardClass, shadow.red, "flex flex-col gap-1.5 rounded-[36px] bg-brand-sky p-6 text-brand-brown sm:px-7")}>
              <span className={eyebrowClass}>Visítanos</span>
              {shop.openingHours ? <span className="text-3xl leading-tight font-extrabold tracking-tight">{shop.openingHours}</span> : null}
              {shop.address ? <span className="text-base">{shop.address}</span> : null}
              {maps ? (
                <a href={maps} target="_blank" rel="noopener noreferrer" className={cn(pillButtonClass("white"), "mt-auto min-h-11 self-start px-5 text-sm")}>
                  Cómo llegar
                  <ExternalLink className="size-4" aria-hidden />
                  <span className="sr-only">(se abre en otra pestaña)</span>
                </a>
              ) : null}
            </div>
          ) : null}
          {third ? <ProductTile product={third} sizes="(max-width: 1024px) 100vw, 430px" shadowTone="brown" /> : null}
        </div>
      </div>
    </section>
  );
}

/**
 * The presentation video (D-037) beside a short text: the client's own clip,
 * served from our storage, muted, looping, with a pause control. Nothing
 * when shop_info has no video.
 */
export function PresentationSection({ shop, video }: { shop: ShopInfo; video: SiteVideo | null }) {
  if (!video) return null;
  return (
    <section aria-labelledby="video-title" className={cn(containerClass, "grid items-center gap-8 pt-16 sm:pt-20 lg:grid-cols-[1fr_1.6fr] lg:gap-12")}>
      <div className="flex flex-col gap-4">
        <p className={eyebrowClass}>En la casa</p>
        <h2 id="video-title" className="text-4xl font-light tracking-tight sm:text-6xl">
          Recién <b className="font-extrabold">servida</b>
        </h2>
        <p className="max-w-[46ch] text-lg leading-relaxed">Así sale una copa del mostrador de {shop.name}: helado, fruta y salsa, armados al momento.</p>
      </div>
      <PresentationVideo video={video} label={`Vídeo de presentación de ${shop.name}: se sirve una copa de helado con fruta`} />
    </section>
  );
}

/** «La carta en cuatro bocados»: a few products with a photo and the way to the full menu. */
export function MenuTeaser({ products }: { products: FeaturedProduct[] }) {
  if (products.length === 0) return null;
  return (
    <section aria-labelledby="teaser-title" className={cn(containerClass, "py-16 sm:py-20")}>
      <div className="mb-7 flex flex-wrap items-baseline justify-between gap-4">
        <h2 id="teaser-title" className="text-4xl font-light tracking-tight sm:text-6xl">
          La carta <b className="font-extrabold">{products.length === 4 ? "en cuatro bocados" : "en bocados"}</b>
        </h2>
        <Link href="/carta" className="inline-flex items-center gap-2 rounded-md text-lg font-extrabold underline-offset-4 outline-none hover:text-brand-red hover:underline focus-visible:ring-3 focus-visible:ring-ring/50">
          Ver la carta completa {arrow}
        </Link>
      </div>
      <ul className="grid gap-7 sm:grid-cols-2 lg:grid-cols-4">
        {products.map((p, i) => (
          <li key={p.id} data-testid="home-product" data-product={p.name} className={cn(cardClass, i % 2 ? shadow.red : shadow.brown, "flex min-w-0 flex-col gap-2.5 bg-brand-white p-3 pb-5")}>
            <ProductImage src={p.imageUrl} alt={p.name} className="aspect-square rounded-[22px] border-3 border-brand-brown" sizes="(max-width: 640px) 100vw, 320px" />
            <span className={cn(eyebrowClass, "px-1.5 text-brand-brown-light")}>{p.categoryName}</span>
            <div className="flex items-center justify-between gap-2 px-1.5">
              <h3 className="min-w-0 text-xl font-extrabold">{p.name}</h3>
              <span data-testid="home-price" className={pricePillClass}>
                {price(p.priceCents)}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Live promotions on a white card (always present, so the header's link has
 * a target) next to the sky-blue contact card. An empty list says so.
 */
export function PromotionsAndContact({ shop, promotions }: { shop: ShopInfo; promotions: PublicPromotion[] }) {
  const withContact = hasContact(shop);
  return (
    <div className={cn(containerClass, "grid items-start gap-10 pt-2 pb-20 sm:pb-24", withContact && "lg:grid-cols-[1.4fr_1fr]")}>
      <section id="promociones" aria-labelledby="promociones-title" className={cn(cardClass, shadow.brownLarge, "scroll-mt-4 overflow-hidden rounded-[36px] bg-brand-white")}>
        <h2 id="promociones-title" className="border-b-3 border-brand-brown px-7 py-5 text-3xl font-extrabold tracking-tight sm:text-4xl">
          Promociones
        </h2>
        {promotions.length === 0 ? (
          <div className="flex flex-col items-start gap-5 p-7">
            <p className="text-lg">Por ahora no hay promociones vigentes. Mientras tanto, mira la carta.</p>
            <Link href="/carta" className={pillButtonClass("red", "brown")}>
              Ver la carta {arrow}
            </Link>
          </div>
        ) : (
          <ul className="divide-y-3 divide-brand-brown">
            {promotions.map((p) => (
              <li key={p.id} data-testid="site-promotion" data-promotion={p.title} className={cn("grid min-w-0", p.imageUrl && "sm:grid-cols-2")}>
                {p.imageUrl ? (
                  <div className="relative aspect-[4/3] border-brand-brown max-sm:border-b-3 sm:aspect-auto sm:min-h-80 sm:border-r-3">
                    <Image src={p.imageUrl} alt={p.title} fill sizes="(max-width: 640px) 100vw, 400px" unoptimized className="object-cover" />
                  </div>
                ) : null}
                <div className="flex min-w-0 flex-col gap-3 p-7">
                  <h3 className="text-2xl leading-tight font-extrabold sm:text-3xl">{p.title}</h3>
                  {p.description ? <p className="text-lg leading-relaxed text-brand-brown-light">{p.description}</p> : null}
                  {p.endsAt !== null ? <p className={cn(eyebrowClass, "mt-auto pt-2")}>Hasta el {untilDay.format(p.endsAt)}</p> : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      <ContactCard shop={shop} />
    </div>
  );
}

type ContactRow = { key: string; label: string; value: string; href?: string };

/** Contact details that exist; null fields are left out, and so is the card when nothing remains. */
function ContactCard({ shop }: { shop: ShopInfo }) {
  if (!hasContact(shop)) return null;
  const rows: ContactRow[] = [];
  if (shop.address) rows.push({ key: "address", label: "Dirección", value: shop.address });
  else if (shop.city) rows.push({ key: "city", label: "Ciudad", value: shop.city });
  if (shop.openingHours) rows.push({ key: "hours", label: "Horario", value: shop.openingHours });
  if (shop.phone) rows.push({ key: "phone", label: "Teléfono", value: shop.phone, href: telHref(shop.phone) });
  if (shop.email) rows.push({ key: "email", label: "Correo", value: shop.email, href: `mailto:${shop.email}` });
  const socials = socialNetworks(shop);
  const maps = mapsHref(shop);
  return (
    <section id="contacto" aria-labelledby="contacto-title" className={cn(cardClass, shadow.redLarge, "flex scroll-mt-4 flex-col gap-5 rounded-[36px] bg-brand-sky p-7 text-brand-brown sm:p-8")}>
      <div>
        <p className={eyebrowClass}>Visítanos</p>
        <h2 id="contacto-title" className="mt-1 text-3xl font-extrabold tracking-tight sm:text-4xl">
          Contacto
        </h2>
      </div>
      <dl className="grid gap-x-4 gap-y-3 text-lg sm:grid-cols-[auto_1fr]">
        {rows.map(({ key, label, value, href }) => (
          // A <dl> group may only hold <dt>/<dd> (axe «dlitem»).
          <div key={key} data-testid={`contact-${key}`} className="min-w-0 sm:col-span-2 sm:grid sm:grid-cols-subgrid">
            <dt className="font-extrabold">{label}</dt>
            <dd className="break-words">
              {href ? (
                <a href={href} className="underline underline-offset-4 outline-none hover:text-brand-red focus-visible:ring-3 focus-visible:ring-ring/50">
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
        <ul className="flex flex-wrap gap-3" aria-label="Redes sociales">
          {socials.map(({ key, name, url, Icon }) => (
            <li key={key}>
              <a href={url} {...externalLinkProps} data-testid={`social-${key}`} className={cn(pillButtonClass("white"), "min-h-11 px-5")}>
                {Icon ? <Icon className="size-5 shrink-0" /> : null}
                {name}
                <span className="sr-only">{NEW_TAB}</span>
              </a>
            </li>
          ))}
        </ul>
      ) : null}
      {shop.phone || maps || shop.whatsappUrl ? (
        <div className="mt-auto flex flex-wrap gap-3">
          {shop.whatsappUrl ? <WhatsAppButton url={shop.whatsappUrl} testId="contact-whatsapp" /> : null}
          {shop.phone ? (
            <a href={telHref(shop.phone)} className={pillButtonClass("brown")}>
              <Phone className="size-5" aria-hidden />
              Llamar
            </a>
          ) : null}
          {maps ? (
            <a href={maps} target="_blank" rel="noopener noreferrer" className={pillButtonClass("white")}>
              Cómo llegar
              <ExternalLink className="size-4" aria-hidden />
              <span className="sr-only">(se abre en otra pestaña)</span>
            </a>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
