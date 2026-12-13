"use client";

import { Search } from "lucide-react";
import { useId, useMemo, useState, type ReactNode } from "react";
import { ProductImage } from "@/components/catalog/product-image";
import { cn } from "@/lib/utils";
import type { MenuSection } from "@/modules/site/domain/menu";
import { Money } from "@/shared/money";
import { cardClass, eyebrowClass, pricePillClass, shadow } from "./site-styles";

/** Lower case without accents, so «cafe» finds «Café». */
const fold = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** The product name with its last word in bold, as on the design's cards. */
function SplitName({ name }: { name: string }) {
  const words = name.split(" ");
  const last = words.pop()!;
  return (
    <>
      {words.length > 0 ? `${words.join(" ")} ` : null}
      <b className="font-extrabold">{last}</b>
    </>
  );
}

/**
 * The full menu with a category filter (with counts) and a search box. It
 * receives the menu already read from the database; filtering happens in the
 * browser, and without JavaScript every product is listed.
 */
export function CartaBrowser({ menu, aside }: { menu: MenuSection[]; aside?: ReactNode }) {
  const [category, setCategory] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const searchId = useId();
  const items = useMemo(() => menu.flatMap((s) => s.products.map((p) => ({ ...p, categoryId: s.categoryId, categoryName: s.categoryName }))), [menu]);
  const needle = fold(query.trim());
  const shown = items.filter(
    (p) => (category === null || p.categoryId === category) && (needle === "" || fold(`${p.name} ${p.description ?? ""} ${p.categoryName}`).includes(needle)),
  );
  const filters = [{ id: null, name: "Todo", count: items.length }, ...menu.map((s) => ({ id: s.categoryId, name: s.categoryName, count: s.products.length }))];

  return (
    // Phones read title and search first, then the category row, then the cards; desktop puts the categories in a side column.
    <div className="grid gap-x-10 gap-y-8 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <div className="flex flex-wrap items-end justify-between gap-6 lg:col-start-2 lg:row-start-1">
          <div>
            <p className={eyebrowClass}>Precios sin IVA</p>
            <h1 className="mt-1.5 text-6xl leading-none font-light tracking-tight sm:text-8xl">
              La{" "}
              <span className="inline-block rounded-full border-3 border-brand-brown bg-brand-red px-5 pb-2 font-extrabold text-brand-white">carta</span>
            </h1>
          </div>
          <div className="flex w-full flex-col gap-2 sm:w-80">
            <label htmlFor={searchId} className={eyebrowClass}>
              Buscar
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2" aria-hidden />
              <input
                id={searchId}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Copa, frutilla, café…"
                className="h-13 w-full rounded-full border-3 border-brand-brown bg-brand-white pr-5 pl-12 text-base font-semibold text-brand-brown shadow-[4px_4px_0_var(--brand-brown)] outline-none placeholder:text-brand-brown-light focus-visible:ring-3 focus-visible:ring-ring/50"
              />
            </div>
          </div>
        </div>

      <aside className="flex min-w-0 flex-col gap-6 lg:sticky lg:top-6 lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:self-start">
        <div className={cn(cardClass, shadow.brown, "bg-brand-sky p-5 text-brand-brown")}>
          <h2 id="categorias-title" className={eyebrowClass}>
            Categorías
          </h2>
          <div role="group" aria-labelledby="categorias-title" className="-mx-5 mt-3 flex gap-2 overflow-x-auto px-5 pb-1 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0 lg:pb-0 lg:gap-1.5">
            {filters.map((f) => {
              const active = f.id === category;
              return (
                <button
                  key={f.id ?? "all"}
                  type="button"
                  aria-pressed={active}
                  data-testid="carta-filter"
                  onClick={() => setCategory(f.id)}
                  className={cn(
                    // relative: keeps the sr-only counts inside the scrolling row on phones, or they widen the page.
                    "relative flex min-h-11 shrink-0 items-center justify-between gap-3 rounded-full border-3 px-4 text-left font-heading text-base font-extrabold outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                    active ? "border-brand-brown bg-brand-red text-brand-white" : "border-brand-white bg-brand-white text-brand-brown hover:border-brand-brown",
                  )}
                >
                  <span>{f.name}</span>
                  <span className="text-sm font-bold tabular-nums">
                    <span className="sr-only">, </span>
                    {f.count}
                    <span className="sr-only"> {f.count === 1 ? "producto" : "productos"}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        {aside ? <div className="hidden lg:block">{aside}</div> : null}
      </aside>
      <div className="flex min-w-0 flex-col gap-9 lg:col-start-2">
        <p role="status" className="sr-only">
          {shown.length === 1 ? "1 producto" : `${shown.length} productos`}
        </p>
        {shown.length === 0 ? (
          <p className="text-lg">{items.length === 0 ? "La carta se está actualizando. Pregunta por los productos en el local." : "No encontramos productos con esa búsqueda. Prueba con otra palabra."}</p>
        ) : (
          <ul className="grid grid-flow-row-dense gap-7 md:grid-cols-2 xl:grid-cols-3">
            {shown.map((p, i) => {
              const wide = i % 4 === 0;
              return (
                <li
                  key={p.id}
                  data-testid="site-product"
                  data-product={p.name}
                  className={cn(cardClass, i % 2 ? shadow.red : shadow.brown, "flex min-w-0 flex-col gap-2.5 bg-brand-white p-3 pb-5", wide && "md:col-span-2")}
                >
                  <ProductImage
                    src={p.imageUrl}
                    alt={p.name}
                    className={cn("rounded-[22px] border-3 border-brand-brown", wide ? "aspect-[16/8.4]" : "aspect-square")}
                    sizes={wide ? "(max-width: 768px) 100vw, 640px" : "(max-width: 768px) 100vw, 320px"}
                  />
                  <span className={cn(eyebrowClass, "px-1.5 text-brand-brown-light")}>{p.categoryName}</span>
                  <div className="flex items-start justify-between gap-3 px-1.5">
                    <h3 className="min-w-0 text-2xl leading-tight font-light">
                      <SplitName name={p.name} />
                    </h3>
                    <span data-testid="site-price" className={cn(pricePillClass, "text-lg")}>
                      {Money.fromCents(p.priceCents).format()}
                    </span>
                  </div>
                  {p.description ? <p className="px-1.5 text-base text-brand-brown-light">{p.description}</p> : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
