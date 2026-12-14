import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { ProductImage } from "@/components/catalog/product-image";
import { cn } from "@/lib/utils";
import type { PublicPromotion } from "@/modules/promotions/domain/promotion";
import type { DailyPick } from "@/modules/site/application/site-service";
import type { FeaturedProduct } from "@/modules/site/domain/menu";
import type { ShopInfo, SiteVideo } from "@/modules/site/domain/shop-info";
import { Money } from "@/shared/money";
import { PillTitle } from "./pill-title";
import { PresentationVideo } from "./presentation-video";
import { cardClass, containerClass, eyebrowClass, pillButtonClass, pricePillClass, shadow } from "./site-styles";

const untilDay = new Intl.DateTimeFormat("es-EC", { day: "numeric", month: "long", timeZone: "America/Guayaquil" });
const price = (cents: number) => Money.fromCents(cents).format();
/** «La Rosinelda» → lead «La», pill «Rosinelda»: the shop's last word goes on the pill. */
function splitName(name: string): { lead?: string; word: string } {
  const words = name.trim().split(/\s+/);
  const word = words.pop()!;
  return { lead: words.length > 0 ? words.join(" ") : undefined, word };
}

const arrow = <ArrowRight className="size-5 shrink-0" strokeWidth={3} aria-hidden />;

/**
 * Opening block (D-039): the presentation video across the whole width (its
 * poster first, no autoplay with reduced motion, a pause button), under a
 * brown veil that keeps the white text at AA contrast whatever the frame.
 * Centred on it: the shop's name on its pill, the slogan and the two ways
 * forward. Without a video, the hero photo; without either, plain brown.
 */
export function HomeHero({ shop, video }: { shop: ShopInfo; video: SiteVideo | null }) {
  return (
    <section aria-labelledby="site-title" data-testid="home-hero" className="relative isolate flex min-h-[min(78svh,760px)] items-center overflow-hidden border-b-3 border-brand-brown bg-brand-brown">
      {video ? (
        <PresentationVideo video={video} variant="hero" label={`Vídeo de presentación de ${shop.name}: se sirve una copa de helado con fruta`} />
      ) : shop.heroImageUrl ? (
        <Image src={shop.heroImageUrl} alt="" fill preload fetchPriority="high" sizes="100vw" unoptimized className="-z-20 object-cover" />
      ) : null}
      {/* --hero-veil, 75 % brown: over a pure white frame white text still has 5.12:1 (D-041). */}
      <div aria-hidden data-testid="hero-veil" className="pointer-events-none absolute inset-0 -z-10 bg-hero-veil" />
      <div className={cn(containerClass, "relative flex flex-col items-center gap-6 py-20 text-center text-brand-white sm:py-24")}>
        {shop.tagline ? <p className={eyebrowClass}>{shop.tagline}</p> : null}
        <h1 id="site-title" className="text-6xl leading-[1.05] tracking-tight sm:text-8xl">
          <PillTitle {...splitName(shop.name)} outline="white" align="center" testId="pill-name" />
        </h1>
        <p className="text-3xl leading-tight font-light tracking-tight sm:text-5xl">
          Cada copa, <b className="font-extrabold">una fiestita</b>.
        </p>
        <div className="mt-2 flex flex-wrap justify-center gap-4">
          <Link href="/#arma-tu-helado" data-testid="hero-builder" className={pillButtonClass("red", "yellow")}>
            Arma tu helado {arrow}
          </Link>
          <Link href="/carta" data-testid="hero-menu" className={pillButtonClass("yellow", "red")}>
            Ver la carta {arrow}
          </Link>
        </div>
      </div>
    </section>
  );
}

/**
 * Live promotions (D-039, formerly «Hoy en la casa»): one card each, with
 * the promotion's picture or a matching photo of the client's
 * (`promotionPictures`). With none live, the featured product with its
 * price; with no featured product either, a line and the way to the menu.
 * Always present, so the header's link has a target. On the diluted yellow
 * band (the builder's brown rule above, its own below), white cards with brown shadows (D-041).
 */
export function PromotionsSection({ promotions, pictures, featured }: { promotions: PublicPromotion[]; pictures: (string | null)[]; featured: FeaturedProduct | null }) {
  return (
    <section id="promociones" aria-labelledby="promociones-title" className="scroll-mt-4 border-b-3 border-brand-brown bg-band-yellow text-brand-brown">
      <div className={cn(containerClass, "pt-10 pb-16 sm:pt-14 sm:pb-20")}>
        <p className={eyebrowClass}>Hoy en la casa</p>
        <h2 id="promociones-title" className="mt-1 mb-7 text-4xl font-light tracking-tight sm:text-6xl">
          <b className="font-extrabold">Promociones</b> vigentes
        </h2>
        {promotions.length > 0 ? (
          <ul className="grid gap-7 md:grid-cols-2">
            {promotions.map((p, i) => (
              <li key={p.id} data-testid="site-promotion" data-promotion={p.title} className={cn(cardClass, shadow.brown, "flex min-w-0 flex-col overflow-hidden rounded-[36px] bg-brand-white")}>
                {pictures[i] ? (
                  <div className="relative aspect-[16/10] border-b-3 border-brand-brown">
                    <Image src={pictures[i]!} alt={p.title} fill sizes="(max-width: 768px) 100vw, 640px" unoptimized className="object-cover" />
                  </div>
                ) : null}
                <div className="flex flex-1 flex-col gap-3 p-6 sm:p-7">
                  <h3 className="text-2xl leading-tight font-extrabold sm:text-3xl">{p.title}</h3>
                  {p.description ? <p className="text-lg leading-relaxed">{p.description}</p> : null}
                  {p.endsAt !== null ? <p className={cn(eyebrowClass, "mt-auto pt-2")}>Hasta el {untilDay.format(p.endsAt)}</p> : null}
                </div>
              </li>
            ))}
          </ul>
        ) : featured ? (
          <FeaturedCard product={featured} />
        ) : (
          <div className="flex flex-col items-start gap-5">
            <p className="text-lg">Por ahora no hay promociones vigentes. Mientras tanto, mira la carta.</p>
            <Link href="/carta" className={pillButtonClass("red", "brown")}>
              Ver la carta {arrow}
            </Link>
          </div>
        )}
      </div>
    </section>
  );
}

/**
 * «Helado del día» (D-045): the flavour or copa the admin picked in the panel,
 * with its photo or illustration, catalogue price and optional note. On the
 * diluted sky band, like the teaser; nothing at all when none is picked.
 */
export function DailySection({ daily }: { daily: DailyPick | null }) {
  if (!daily) return null;
  return (
    <section aria-labelledby="daily-title" data-testid="daily-pick" data-product={daily.name} className="border-b-3 border-brand-brown bg-band-sky text-brand-brown">
      <div className={cn(containerClass, "py-12 sm:py-16")}>
        <figure className={cn(cardClass, shadow.red, "m-0 grid overflow-hidden rounded-[36px] bg-brand-white sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]")}>
          <ProductImage src={daily.imageUrl} alt={daily.name} className="aspect-square border-brand-brown max-sm:border-b-3 sm:border-r-3" sizes="(max-width: 640px) 100vw, 420px" />
          <figcaption className="flex flex-col items-start justify-center gap-4 p-7 sm:p-9">
            <span className={eyebrowClass}>Hoy recomendamos</span>
            <h2 id="daily-title" className="text-4xl leading-tight font-light tracking-tight sm:text-5xl">
              Helado <b className="font-extrabold">del día</b>
            </h2>
            <span className="text-3xl leading-tight font-extrabold tracking-tight" data-testid="daily-name">
              {daily.name}
            </span>
            {daily.note ? <span className="text-lg">{daily.note}</span> : daily.description ? <span className="text-lg">{daily.description}</span> : null}
            <span data-testid="daily-price" className={cn(pricePillClass, "text-2xl")}>
              {price(daily.priceCents)}
            </span>
          </figcaption>
        </figure>
      </div>
    </section>
  );
}

/** The product chosen in the panel, with its photo and catalogue price, when no promotion is live. */
function FeaturedCard({ product }: { product: FeaturedProduct }) {
  return (
    <figure data-testid="featured-product" data-product={product.name} className={cn(cardClass, shadow.brownLarge, "m-0 grid overflow-hidden rounded-[36px] bg-brand-white md:grid-cols-2")}>
      <ProductImage src={product.imageUrl} alt={product.name} className="aspect-[4/3] border-brand-brown max-md:border-b-3 md:aspect-auto md:min-h-80 md:border-r-3" sizes="(max-width: 768px) 100vw, 640px" />
      <figcaption className="flex flex-col items-start justify-center gap-4 p-7 sm:p-9">
        <span className={eyebrowClass}>{product.categoryName}</span>
        <span className="text-4xl leading-tight font-extrabold tracking-tight">{product.name}</span>
        {product.description ? <span className="text-lg">{product.description}</span> : null}
        <span data-testid="featured-price" className={cn(pricePillClass, "text-2xl")}>
          {price(product.priceCents)}
        </span>
        <Link href="/carta" className={pillButtonClass("red", "brown")}>
          Ver la carta {arrow}
        </Link>
      </figcaption>
    </figure>
  );
}

/**
 * «La carta en cuatro bocados»: a few products with a photo and the way to
 * the full menu, on the diluted sky band with white cards and red shadows
 * (D-041). The featured product, when it is not shown in the
 * promotions, comes first (`featuredId`).
 */
export function MenuTeaser({ products, featuredId }: { products: FeaturedProduct[]; featuredId: number | null }) {
  if (products.length === 0) return null;
  return (
    <section aria-labelledby="teaser-title" data-testid="menu-teaser" className="bg-band-sky">
      <div className={cn(containerClass, "py-16 sm:py-20")}>
        <div className="mb-7 flex flex-wrap items-baseline justify-between gap-4">
          <h2 id="teaser-title" className="text-4xl font-light tracking-tight sm:text-6xl">
            La carta <b className="font-extrabold">{products.length === 4 ? "en cuatro bocados" : "en bocados"}</b>
          </h2>
          <Link href="/carta" className="inline-flex items-center gap-2 rounded-md text-lg font-extrabold underline-offset-4 outline-none hover:text-brand-red hover:underline focus-visible:ring-3 focus-visible:ring-ring/50">
            Ver la carta completa {arrow}
          </Link>
        </div>
        <ul className="grid gap-7 sm:grid-cols-2 lg:grid-cols-4">
          {products.map((p) => (
            <li
              key={p.id}
              data-testid="home-product"
              data-product={p.name}
              data-featured={p.id === featuredId ? "true" : undefined}
              className={cn(cardClass, shadow.red, "flex min-w-0 flex-col gap-2.5 bg-brand-white p-3 pb-5")}
            >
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
      </div>
    </section>
  );
}
