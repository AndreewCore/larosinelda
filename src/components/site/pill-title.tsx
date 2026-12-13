"use client";

import { useLayoutEffect, useRef } from "react";
import { cn } from "@/lib/utils";

/** Room around the letters, in em: the same on every side once the ink is centred. */
const PAD_Y = 0.16;
const PAD_X = 0.42;

/**
 * Pads `pill` so the ink of its word (not the font's line box) sits in the
 * middle, vertically and horizontally. Line boxes differ between Myriad and
 * its Open Sans fallback, and a word without descenders («Rosinelda»,
 * «helado», «carta») leaves the descender space empty below it, which read as
 * a word sitting high (D-039, D-040). The ink comes from the canvas'
 * text metrics in the pill's own font; the baseline from a zero-size probe.
 */
function centreInk(pill: HTMLElement, text: HTMLElement) {
  const style = getComputedStyle(pill);
  const context = document.createElement("canvas").getContext("2d");
  if (!context) return;
  context.font = style.font;
  // The titles are tracked tight; without this the canvas would place the last letter's ink too far right.
  context.letterSpacing = style.letterSpacing === "normal" ? "0px" : style.letterSpacing;
  const ink = context.measureText(text.textContent ?? "");
  const size = parseFloat(style.fontSize);
  // Start from the even padding, then measure where the ink falls inside it.
  pill.style.padding = `${PAD_Y * size}px ${PAD_X * size}px`;
  const probe = document.createElement("span");
  probe.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline";
  text.append(probe);
  const baseline = probe.getBoundingClientRect().bottom;
  probe.remove();
  const box = pill.getBoundingClientRect();
  const border = parseFloat(style.borderTopWidth) || 0;
  const start = text.getBoundingClientRect().left;
  const above = baseline - ink.actualBoundingBoxAscent - (box.top + border);
  const below = box.bottom - border - (baseline + ink.actualBoundingBoxDescent);
  const left = start - ink.actualBoundingBoxLeft - (box.left + border);
  const right = box.right - border - (start + ink.actualBoundingBoxRight);
  // Empty space the font leaves around the ink on each side (descender room, side bearings; may be negative).
  const py = PAD_Y * size;
  const px = PAD_X * size;
  const [inTop, inBottom, inLeft, inRight] = [above - py, below - py, left - px, right - px];
  // The widest of them sets the gap on both sides; the padding fills the rest, never below zero.
  const gapY = Math.max(py, inTop, inBottom);
  const gapX = Math.max(px, inLeft, inRight);
  pill.style.padding = `${gapY - inTop}px ${gapX - inRight}px ${gapY - inBottom}px ${gapX - inLeft}px`;
}

/**
 * The site's one title with a word on the red pill (D-040): the hero's shop
 * name, «Arma tu helado», «La carta». The lead words stay light and share the
 * pill word's baseline; the line wraps centred or from the start. Before the
 * script runs the pill uses the hero's measured padding for Myriad (D-039);
 * then `centreInk` centres the word for the font actually shown, again when
 * the brand font arrives and when the size changes with the breakpoint.
 */
export function PillTitle({
  lead,
  word,
  outline = "brown",
  align = "start",
  testId,
}: {
  lead?: string;
  word: string;
  outline?: "brown" | "white";
  align?: "start" | "center";
  testId?: string;
}) {
  const pillRef = useRef<HTMLSpanElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const pill = pillRef.current;
    const text = textRef.current;
    if (!pill || !text) return;
    let size = "";
    const run = () => {
      // Padding is in px, so only a new font size or font needs a new measure; this also ends the observer loop.
      const now = `${getComputedStyle(pill).font} ${getComputedStyle(pill).letterSpacing}`;
      if (now === size) return;
      size = now;
      centreInk(pill, text);
    };
    const remeasure = () => {
      size = "";
      run();
    };
    run();
    const observer = new ResizeObserver(run);
    observer.observe(pill.parentElement ?? pill);
    document.fonts?.addEventListener("loadingdone", remeasure);
    document.fonts?.ready.then(remeasure).catch(() => undefined);
    return () => {
      observer.disconnect();
      document.fonts?.removeEventListener("loadingdone", remeasure);
    };
  }, [word]);

  return (
    <span className={cn("flex flex-wrap items-baseline gap-x-[0.3em] gap-y-2", align === "center" ? "justify-center" : "justify-start")}>
      {/* The space keeps «Arma tu helado» one phrase for screen readers; flex layout ignores it. */}
      {lead ? <span className="font-light">{lead}</span> : null}{lead ? " " : null}
      <span
        ref={pillRef}
        data-testid={testId}
        data-pill
        className={cn(
          "inline-flex items-baseline rounded-full border-3 bg-brand-red px-[0.45em] pt-[0.2em] pb-[0.08em] leading-none font-extrabold text-brand-white",
          outline === "white" ? "border-brand-white" : "border-brand-brown",
        )}
      >
        <span ref={textRef} data-pill-text>
          {word}
        </span>
      </span>
    </span>
  );
}
