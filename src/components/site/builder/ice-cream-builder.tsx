"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, ArrowRight, RotateCcw } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import {
  buildIceCream,
  builderTotalCents,
  describeIceCream,
  initialSelection,
  normalizeSelection,
  tillLines,
  withBase,
  type BuilderMenu,
  type BuilderOption,
  type BuilderSelection,
  type PieceId,
} from "@/modules/site/domain/ice-cream-builder";
import { Money } from "@/shared/money";
import { cardClass, eyebrowClass, pillButtonClass, pricePillClass, shadow } from "../site-styles";
import { counterClass, floorShadowClass, stageBackdropClass } from "./builder-styles";
import { layoutIceCream, PIECE_SIZES, pieceSrc, scoopPosition, type PieceMask } from "./builder-layout";

const price = (cents: number) => Money.fromCents(cents).format();

type StepId = "base" | "flavours" | "sauce" | "toppings" | "crown" | "cherry" | "final";
const STEP_LABEL: Record<StepId, string> = {
  base: "Base",
  flavours: "Sabores",
  sauce: "Salsa",
  toppings: "Toppings",
  crown: "Corona",
  cherry: "Adorno",
  final: "Tu helado",
};

/** Steps the menu can fill: a step without options (all its products off sale) is skipped. */
function stepsFor(menu: BuilderMenu): StepId[] {
  const steps: StepId[] = ["base", "flavours"];
  if (menu.sauces.length) steps.push("sauce");
  if (menu.toppings.length) steps.push("toppings");
  if (menu.crowns.length) steps.push("crown");
  if (menu.cherry) steps.push("cherry");
  return [...steps, "final"];
}

/**
 * «Arma tu helado» (D-038): pick a base, a flavour per scoop, a sauce,
 * toppings, a crown and the cherry, one step at a time, watching the ice
 * cream take shape with its price. Options and prices come from the database
 * through `menu`; nothing here holds an amount. It ends with the summary to
 * order at the till: no cart, no online order, no order number.
 */
export function IceCreamBuilder({ menu }: { menu: BuilderMenu }) {
  const [selection, setSelection] = useState<BuilderSelection>(() => initialSelection(menu));
  const steps = stepsFor(menu);
  const [stepIndex, setStepIndex] = useState(0);
  const step = steps[stepIndex];
  const built = buildIceCream(menu, selection);
  const total = builderTotalCents(built);
  const description = describeIceCream(built);

  // Moves focus to the new step's title so keyboard and screen reader users start there; not on the first render.
  // The flag is spent at once (D-040): the router keeps the home page alive in a hidden <Activity> while /carta
  // is shown, and re-runs this effect when it comes back; a flag left on focused the title and scrolled the
  // page down to it after «Inicio».
  const headingRef = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    headingRef.current?.focus();
  }, [stepIndex]);
  const goTo = (index: number) => {
    moved.current = true;
    setStepIndex(Math.max(0, Math.min(steps.length - 1, index)));
  };
  const update = (next: Partial<BuilderSelection>) => setSelection((s) => normalizeSelection(menu, { ...s, ...next }));

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-8">
      <div className="sticky top-2 z-10 lg:top-6 lg:self-start">
        <Stage built={built} description={description} total={total} />
      </div>

      <div className="flex min-w-0 flex-col gap-3 lg:gap-4">
        {/* One scrolling row on phones, so the steps do not push the options down; the row scrolls, not the page. */}
        <nav aria-label="Pasos" className="-mx-1 overflow-x-auto px-1 py-1 lg:mx-0 lg:overflow-visible lg:p-0">
          <ol className="flex gap-2 lg:flex-wrap">
            {steps.map((id, i) => (
              <li key={id} className="shrink-0">
                <button
                  type="button"
                  onClick={() => goTo(i)}
                  aria-current={i === stepIndex ? "step" : undefined}
                  className={cn(
                    "flex min-h-11 items-center gap-2 rounded-full border-3 border-brand-brown py-1 pr-4 pl-1.5 font-heading text-sm font-extrabold outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                    i === stepIndex ? "bg-brand-brown text-brand-white" : "bg-brand-white text-brand-brown hover:bg-muted",
                  )}
                >
                  <span className={cn("flex size-7 items-center justify-center rounded-full", i === stepIndex ? "bg-brand-yellow text-brand-brown" : "bg-brand-beige text-brand-brown")}>
                    {i + 1}
                  </span>
                  {STEP_LABEL[id]}
                </button>
              </li>
            ))}
          </ol>
        </nav>

        <section aria-labelledby="builder-step-title" className={cn(cardClass, shadow.brown, "flex flex-col gap-4 bg-brand-white p-4 sm:p-5")} data-testid="builder-step" data-step={step}>
          {step === "final" ? (
            <Summary built={built} description={description} total={total} headingRef={headingRef} onRestart={() => { setSelection(initialSelection(menu)); goTo(0); }} onEdit={() => goTo(0)} />
          ) : (
            <>
              <StepTitle headingRef={headingRef} index={stepIndex} hint={hintFor(step, built.base.scoops)}>
                {titleFor(step)}
              </StepTitle>
              {step === "base" ? (
                <OptionGroup legend="Base" options={menu.bases} type="radio" selected={[selection.baseId]} onPick={(id) => id !== null && setSelection((s) => withBase(menu, s, id))} pieceOf={(o) => o.piece} note={(o) => scoopsLabel(menu.bases.find((b) => b.productId === o.productId)!.scoops)} />
              ) : null}
              {step === "flavours"
                ? selection.flavourIds.map((flavourId, i) => (
                    <OptionGroup
                      key={i}
                      legend={scoopLegend(built.base.kind, i, built.base.scoops)}
                      options={menu.flavours}
                      type="radio"
                      selected={[flavourId]}
                      onPick={(id) => id !== null && update({ flavourIds: selection.flavourIds.map((f, j) => (j === i ? id : f)) })}
                      pieceOf={(o) => o.piece}
                      unpriced
                      compact
                    />
                  ))
                : null}
              {step === "sauce" ? <OptionGroup legend="Salsa" options={menu.sauces} type="radio" selected={[selection.sauceId]} onPick={(id) => update({ sauceId: id })} pieceOf={(o) => o.piece} noneLabel="Sin salsa" /> : null}
              {step === "toppings" ? (
                <OptionGroup
                  legend="Toppings"
                  options={menu.toppings}
                  type="checkbox"
                  selected={selection.toppingIds}
                  onPick={(id) => id !== null && update({ toppingIds: selection.toppingIds.includes(id) ? selection.toppingIds.filter((t) => t !== id) : [...selection.toppingIds, id] })}
                  pieceOf={(o) => o.piece}
                />
              ) : null}
              {step === "crown" ? <OptionGroup legend="Corona" options={menu.crowns} type="radio" selected={[selection.crownId]} onPick={(id) => update({ crownId: id })} pieceOf={(o) => o.piece} noneLabel="Sin corona" /> : null}
              {step === "cherry" && menu.cherry ? (
                <OptionGroup legend="Adorno" options={[menu.cherry]} type="checkbox" selected={selection.cherry ? [menu.cherry.productId] : []} onPick={() => update({ cherry: !selection.cherry })} pieceOf={(o) => o.piece} />
              ) : null}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t-3 border-brand-beige pt-4">
                {stepIndex > 0 ? (
                  <button type="button" onClick={() => goTo(stepIndex - 1)} className={pillButtonClass("white")}>
                    <ArrowLeft className="size-5" strokeWidth={3} aria-hidden />
                    Atrás
                  </button>
                ) : (
                  <span />
                )}
                <button type="button" onClick={() => goTo(stepIndex + 1)} className={pillButtonClass("red", "brown")}>
                  {steps[stepIndex + 1] === "final" ? "Ver cómo queda" : `Siguiente: ${STEP_LABEL[steps[stepIndex + 1]]}`}
                  <ArrowRight className="size-5" strokeWidth={3} aria-hidden />
                </button>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

/** «Bola 1 · izquierda»: where the scoop sits, as the picture shows it. */
function scoopLegend(kind: Parameters<typeof scoopPosition>[0], index: number, scoops: number): string {
  const where = scoopPosition(kind, index, scoops);
  return `Bola ${index + 1}${where ? ` · ${where}` : ""}`;
}

const scoopsLabel = (n: number) => `${n} ${n === 1 ? "bola" : "bolas"}`;

function titleFor(step: Exclude<StepId, "final">): string {
  return { base: "Elige la base", flavours: "Elige el sabor de cada bola", sauce: "¿Con salsa?", toppings: "Agrega toppings", crown: "Ponle corona", cherry: "El toque final" }[step];
}

function hintFor(step: Exclude<StepId, "final">, scoops: number): string {
  return {
    base: "Cada base trae sus bolas incluidas en el precio.",
    flavours: scoops === 1 ? "La bola está incluida en el precio de la base." : `Las ${scoops} bolas están incluidas en el precio de la base.`,
    sauce: "Cae sobre la bola de arriba.",
    toppings: "Puedes elegir varios.",
    crown: "Crema batida encima de todo.",
    cherry: "Una cereza para coronarlo.",
  }[step];
}

/** The step's numbered title; it takes the focus when the step changes. */
function StepTitle({ index, hint, children, headingRef }: { index: number; hint: string; children: ReactNode; headingRef: React.RefObject<HTMLHeadingElement | null> }) {
  return (
    <div className="flex flex-col gap-1">
      <span className={eyebrowClass}>Paso {index + 1}</span>
      <h3 id="builder-step-title" ref={headingRef} tabIndex={-1} className="scroll-mt-[calc(25svh+6rem)] text-2xl leading-tight font-extrabold tracking-tight outline-none sm:text-3xl lg:scroll-mt-6">
        {children}
      </h3>
      <p className="text-base text-brand-brown-light">{hint}</p>
    </div>
  );
}

/**
 * Radio or checkbox cards with the piece's picture, the product's name and
 * its price from the database. Scoops are `unpriced`: the base's price
 * already includes them, as the step's hint says (D-040). `noneLabel`
 * adds a first radio that clears the choice.
 */
function OptionGroup({
  legend,
  options,
  type,
  selected,
  onPick,
  pieceOf,
  noneLabel,
  note,
  unpriced = false,
  compact = false,
}: {
  legend: string;
  options: readonly BuilderOption[];
  type: "radio" | "checkbox";
  selected: readonly (number | null)[];
  onPick: (productId: number | null) => void;
  pieceOf: (o: BuilderOption) => PieceId;
  noneLabel?: string;
  note?: (o: BuilderOption) => string;
  unpriced?: boolean;
  compact?: boolean;
}) {
  const name = useId();
  const cards: { id: number | null; label: string; piece: PieceId | null; priceLabel: string | null; extra?: string }[] = [
    ...(noneLabel ? [{ id: null, label: noneLabel, piece: null, priceLabel: null }] : []),
    ...options.map((o) => ({ id: o.productId, label: o.name, piece: pieceOf(o), priceLabel: unpriced ? null : price(o.priceCents), extra: note?.(o) })),
  ];
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className={cn(eyebrowClass, "mb-2")}>{legend}</legend>
      <div className={cn("grid gap-2", compact ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-2 sm:grid-cols-3")}>
        {cards.map((card) => {
          const checked = selected.includes(card.id);
          return (
            <label
              key={card.id ?? "none"}
              data-testid="builder-option"
              className={cn(
                "relative flex min-h-12 cursor-pointer flex-col items-center gap-1 rounded-[20px] border-3 border-brand-brown px-2 py-1.5 text-center text-brand-brown",
                "has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50",
                checked ? "bg-brand-yellow shadow-[3px_3px_0_var(--brand-brown)]" : "bg-brand-white hover:bg-muted",
              )}
            >
              <input
                type={type}
                name={type === "radio" ? name : undefined}
                checked={checked}
                onChange={() => onPick(card.id)}
                className="sr-only"
              />
              {card.piece ? (
                <span className={cn("flex w-full items-end justify-center", compact ? "h-11" : "h-14")}>
                  <Image src={pieceSrc(card.piece)} alt="" width={PIECE_SIZES[card.piece][0]} height={PIECE_SIZES[card.piece][1]} unoptimized className="h-full w-auto max-w-full object-contain" />
                </span>
              ) : (
                <span aria-hidden className={cn("flex w-full items-center justify-center font-heading text-3xl font-extrabold", compact ? "h-11" : "h-14")}>
                  –
                </span>
              )}
              <span className="text-sm leading-tight font-extrabold">{card.label}</span>
              {card.extra ? <span className="text-xs font-semibold">{card.extra}</span> : null}
              {card.priceLabel ? <span className={cn(pricePillClass, "bg-brand-white px-2.5 text-xs")}>{card.priceLabel}</span> : null}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Inline style of a mask (D-039): unprefixed and -webkit- for Safari, whose composite keyword differs. */
function maskStyle(mask: PieceMask | undefined): React.CSSProperties {
  if (!mask) return {};
  return {
    mask: mask.layers,
    WebkitMask: mask.layers,
    ...(mask.composite ? { maskComposite: mask.composite, WebkitMaskComposite: "source-out" } : {}),
  };
}

/**
 * The ice cream drawn from its pieces, on a counter, with the live total.
 * One image for assistive technology, named by `description`; the pieces
 * themselves are decorative. The stage is a size container: the masks that
 * sink the scoops into a vessel are measured in its cqw.
 */
function Stage({ built, description, total }: { built: ReturnType<typeof buildIceCream>; description: string; total: number }) {
  const { pieces, shadow: floor } = layoutIceCream(built);
  return (
    <figure data-testid="builder-picture" className={cn(cardClass, shadow.red, "m-0 flex flex-col overflow-hidden lg:rounded-[36px]")}>
      <div className={cn("relative", stageBackdropClass)}>
        {/* The counter's front edge: the base stands on it. */}
        <div aria-hidden className={cn("absolute inset-x-0 bottom-0 h-[11%]", counterClass)} />
        <div className="relative mx-auto aspect-[4/5] h-[25svh] min-h-40 [container-type:inline-size] lg:h-[min(540px,calc(100svh-21rem))]" role="img" aria-label={description} data-testid="builder-stage">
          <div
            aria-hidden
            data-testid="builder-shadow"
            className={cn("absolute aspect-[7/2] translate-y-1/2 rounded-[50%] motion-safe:transition-[left,width] motion-safe:duration-500", floorShadowClass)}
            style={{ left: `${floor.left}%`, bottom: `${floor.bottom}%`, width: `${floor.width}%` }}
          />
          {pieces.map((p) => (
            <Image
              key={`${p.key}-${p.piece}`}
              src={pieceSrc(p.piece)}
              alt=""
              width={PIECE_SIZES[p.piece][0]}
              height={PIECE_SIZES[p.piece][1]}
              unoptimized
              draggable={false}
              data-piece={p.piece}
              data-masked={p.mask ? (p.mask.composite ? "sheen" : "rim") : undefined}
              className={cn(
                "pointer-events-none absolute h-auto max-w-none select-none",
                // Movement only when the visitor allows it (prefers-reduced-motion): otherwise pieces just appear in place.
                "motion-safe:transition-[left,bottom,width] motion-safe:duration-500 motion-safe:ease-out",
                "motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-8 motion-safe:duration-500",
              )}
              style={{ left: `${p.left}%`, bottom: `${p.bottom}%`, width: `${p.width}%`, zIndex: p.z, opacity: p.opacity, ...maskStyle(p.mask) }}
            />
          ))}
        </div>
      </div>
      <figcaption className="flex items-center justify-between gap-3 border-t-3 border-brand-brown bg-brand-white px-5 py-2 lg:py-3">
        <span className="flex flex-col">
          <span className={eyebrowClass}>Total</span>
          <span className="text-xs">Precio sin IVA</span>
        </span>
        <output aria-live="polite" data-testid="builder-total" className={cn(pricePillClass, "text-xl lg:text-2xl")}>
          {price(total)}
        </output>
      </figcaption>
    </figure>
  );
}

/** «Así queda tu helado · Pídelo así en la caja»: what to ask for, line by line, with the prices the till will charge. */
function Summary({
  built,
  description,
  total,
  headingRef,
  onEdit,
  onRestart,
}: {
  built: ReturnType<typeof buildIceCream>;
  description: string;
  total: number;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  onEdit: () => void;
  onRestart: () => void;
}) {
  const [base, ...extras] = tillLines(built);
  const flavours = built.flavours.map((f) => f.name).join(", ");
  return (
    <div className="flex flex-col gap-5" data-testid="builder-summary">
      <div className="flex flex-col gap-1">
        <h3 ref={headingRef} tabIndex={-1} className="scroll-mt-[calc(25svh+6rem)] text-3xl leading-tight font-extrabold tracking-tight outline-none sm:text-4xl lg:scroll-mt-6">
          Así queda tu helado
        </h3>
        <p className="font-heading text-xl font-extrabold text-brand-red">Pídelo así en la caja</p>
        <p className="text-base">{description}.</p>
      </div>
      <ul className="flex flex-col divide-y-3 divide-brand-beige border-y-3 border-brand-beige">
        <li className="flex items-start justify-between gap-3 py-3" data-testid="builder-line">
          <span className="flex flex-col">
            <span className="font-extrabold">{base.name}</span>
            <span className="text-sm text-brand-brown-light">
              {built.base.scoops === 1 ? "Bola" : "Bolas"}: {flavours}
            </span>
          </span>
          <span className={pricePillClass}>{price(base.priceCents)}</span>
        </li>
        {extras.map((line) => (
          <li key={line.productId} className="flex items-center justify-between gap-3 py-3" data-testid="builder-line">
            <span className="font-extrabold">{line.name}</span>
            <span className={pricePillClass}>{price(line.priceCents)}</span>
          </li>
        ))}
      </ul>
      <p className="flex items-center justify-between gap-3">
        <span className="flex flex-col">
          <span className="text-lg font-extrabold">Total</span>
          <span className="text-sm text-brand-brown-light">Precio sin IVA: la caja suma el IVA.</span>
        </span>
        <span data-testid="builder-summary-total" className={cn(pricePillClass, "text-2xl")}>
          {price(total)}
        </span>
      </p>
      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={onEdit} className={pillButtonClass("white")}>
          <ArrowLeft className="size-5" strokeWidth={3} aria-hidden />
          Cambiar algo
        </button>
        <button type="button" onClick={onRestart} className={pillButtonClass("yellow", "brown")}>
          <RotateCcw className="size-5" strokeWidth={3} aria-hidden />
          Empezar de nuevo
        </button>
        <Link href="/carta" className={pillButtonClass("red", "brown")}>
          Ver la carta
          <ArrowRight className="size-5" strokeWidth={3} aria-hidden />
        </Link>
      </div>
    </div>
  );
}
