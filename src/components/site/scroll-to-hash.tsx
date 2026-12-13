"use client";

import { useEffect } from "react";

/** How long a hash target is held in place while the page streams, fonts swap and media load (D-040). */
const HOLD_MS = 4000;
/** Input that means the visitor is scrolling by themselves: the page is theirs again. */
const USER_INPUT = ["wheel", "touchstart", "keydown", "pointerdown"] as const;

/** The element a same-origin link points at on the current page, or null. */
function targetIdOf(anchor: HTMLAnchorElement): string | null {
  const url = new URL(anchor.href, window.location.href);
  return url.origin === window.location.origin && url.hash.length > 1 ? decodeURIComponent(url.hash.slice(1)) : null;
}

/**
 * Keeps the section named by `id` with its top at its scroll margin until
 * the layout settles or the visitor scrolls. Returns a function that stops.
 */
function holdTarget(id: string): () => void {
  const until = performance.now() + HOLD_MS;
  let frame = 0;
  let reached = false; // the router may change the URL a few frames after the click
  const stop = () => {
    cancelAnimationFrame(frame);
    for (const type of USER_INPUT) window.removeEventListener(type, stop, true);
  };
  const tick = () => {
    if (performance.now() > until) return stop();
    const here = window.location.hash === `#${id}`;
    if (!here && reached) return stop(); // another link took over
    reached ||= here;
    const el = here ? document.getElementById(id) : null;
    if (el) {
      const margin = parseFloat(getComputedStyle(el).scrollMarginTop) || 0;
      const delta = el.getBoundingClientRect().top - margin;
      const bottom = document.documentElement.scrollHeight - window.innerHeight;
      // A section near the end of the page (the footer's contact) stops at the bottom, as far as it can go.
      const target = Math.max(0, Math.min(bottom, window.scrollY + delta));
      if (Math.abs(target - window.scrollY) > 1) window.scrollTo({ top: target, behavior: "instant" });
    }
    frame = requestAnimationFrame(tick);
  };
  // The click that started this has already gone down, so any later input is the visitor's own.
  for (const type of USER_INPUT) window.addEventListener(type, stop, { capture: true, passive: true });
  frame = requestAnimationFrame(tick);
  return stop;
}

/**
 * Brings every hash link of the public site to its section and holds it
 * there (D-040). The browser's and the router's own jump land too early: the
 * home page's sections stream in after it, the mobile drawer hands the focus
 * back to its button as it closes, and the Myriad swap and the pictures move
 * the layout afterwards. It acts on mount (a direct visit to /#promociones, a
 * link from /carta, or the page shown again from the router's cache), on a
 * click on a same-page hash link and on back/forward; links without a hash
 * («Inicio») are left to the router, which goes to the top.
 */
export function ScrollToHash() {
  useEffect(() => {
    let stop = () => {};
    const start = (id: string) => {
      stop();
      stop = holdTarget(id);
    };
    const fromLocation = () => {
      if (window.location.hash.length > 1) start(decodeURIComponent(window.location.hash.slice(1)));
    };
    const onClick = (event: MouseEvent) => {
      const anchor = (event.target as Element | null)?.closest?.("a[href]");
      if (!(anchor instanceof HTMLAnchorElement) || event.defaultPrevented === false) return;
      const id = targetIdOf(anchor);
      // The router updates the URL in a transition; wait for it, then hold the section.
      if (id) requestAnimationFrame(() => start(id));
    };
    fromLocation();
    window.addEventListener("popstate", fromLocation);
    window.addEventListener("hashchange", fromLocation);
    window.addEventListener("click", onClick);
    return () => {
      stop();
      window.removeEventListener("popstate", fromLocation);
      window.removeEventListener("hashchange", fromLocation);
      window.removeEventListener("click", onClick);
    };
  }, []);
  return null;
}
