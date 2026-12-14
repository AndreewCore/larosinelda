import { SiteBandFrame, SiteFooter, SiteHeader } from "@/components/site/site-chrome";
import { cardClass, containerClass, skyAfternoonBgClass } from "@/components/site/site-styles";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** Pulse only when the visitor allows motion; the block stays put either way. */
function Bone({ className }: { className?: string }) {
  return <Skeleton className={cn("animate-none bg-brand-brown/10 motion-safe:animate-pulse", className)} />;
}

/** An outlined product card: picture, name, price pill and a line of text. */
function CardBone() {
  return (
    <div className={cn(cardClass, "flex h-80 flex-col gap-3 border-brand-brown/20 bg-brand-white/60 p-4")}>
      <Bone className="h-40 rounded-[22px]" />
      <div className="flex items-center justify-between gap-3">
        <Bone className="h-6 w-1/2" />
        <Bone className="h-7 w-16 rounded-full" />
      </div>
      <Bone className="h-4 w-4/5" />
    </div>
  );
}

/**
 * Home placeholder shaped like the page (D-044): the brown video hero, the
 * builder (cup and choices), the promotions and the four teaser cards, with
 * their heights reserved so nothing jumps when the data arrives.
 */
export function HomeSkeleton() {
  return (
    <div aria-busy="true" data-testid="home-skeleton">
      <span className="sr-only">Cargando…</span>
      <div className="flex min-h-[min(78svh,760px)] flex-col items-center justify-center gap-6 bg-brand-brown px-4">
        <Skeleton className="h-20 w-3/4 max-w-xl animate-none bg-brand-brown-light motion-safe:animate-pulse" />
        <Skeleton className="h-10 w-1/2 max-w-md animate-none bg-brand-brown-light motion-safe:animate-pulse" />
        <Skeleton className="h-14 w-48 animate-none rounded-full bg-brand-brown-light motion-safe:animate-pulse" />
      </div>
      <section className={cn(containerClass, "grid gap-8 py-16 lg:grid-cols-[1fr_1.2fr]")}>
        <Bone className="h-[420px] rounded-[30px]" />
        <div className="flex flex-col gap-4">
          <Bone className="h-10 w-2/3" />
          <Bone className="h-5 w-full" />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {Array.from({ length: 6 }, (_, i) => (
              <Bone key={i} className="h-24 rounded-[22px]" />
            ))}
          </div>
        </div>
      </section>
      <section className={cn(containerClass, "flex flex-col gap-6 py-12")}>
        <Bone className="h-10 w-64" />
        <div className="grid gap-7 md:grid-cols-2">
          <Bone className="h-72 rounded-[30px]" />
          <Bone className="h-72 rounded-[30px]" />
        </div>
      </section>
      <section className={cn(containerClass, "flex flex-col gap-6 py-12")}>
        <Bone className="h-10 w-72" />
        <div className="grid gap-7 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <CardBone key={i} />
          ))}
        </div>
      </section>
    </div>
  );
}

/**
 * Menu placeholder shaped like the page (D-044): the search and the category
 * chips, the visit card beside the grid, and the product cards.
 */
export function CartaSkeleton() {
  return (
    <div aria-busy="true" data-testid="carta-skeleton" className="flex flex-col gap-8">
      <span className="sr-only">Cargando…</span>
      <Bone className="h-12 w-2/3 max-w-md" />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <Bone className="h-12 w-full rounded-full sm:max-w-sm" />
        <div className="flex flex-wrap gap-2">
          {["w-20", "w-24", "w-28", "w-20", "w-24"].map((w, i) => (
            <Bone key={i} className={cn("h-10 rounded-full", w)} />
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-10 lg:flex-row">
        <Bone className="h-56 rounded-[30px] lg:w-72" />
        <div className="grid flex-1 gap-7 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <CardBone key={i} />
          ))}
        </div>
      </div>
    </div>
  );
}

/** Route-level frame of a public page while it loads: band, header, skeleton, footer. */
export function PublicPageLoading({ current, children, mainClassName }: { current: "inicio" | "carta"; children: React.ReactNode; mainClassName?: string }) {
  return (
    <div data-testid="public-page" className={cn("relative isolate flex min-h-full flex-1 flex-col text-brand-brown", skyAfternoonBgClass)}>
      <SiteBandFrame />
      <SiteHeader current={current} />
      <main className={cn("flex-1", mainClassName)}>{children}</main>
      <SiteFooter />
    </div>
  );
}
