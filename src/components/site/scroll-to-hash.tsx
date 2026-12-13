"use client";

import { useEffect } from "react";

/**
 * Scrolls to the element `id` when the URL's hash names it. The home page's
 * sections stream in after the browser (or the client router) has already
 * tried to jump to /#arma-tu-helado and found nothing; this runs once the
 * section exists (D-039). Instant, so it never animates for anyone.
 */
export function ScrollToHash({ id }: { id: string }) {
  useEffect(() => {
    if (window.location.hash === `#${id}`) document.getElementById(id)?.scrollIntoView({ block: "start" });
  }, [id]);
  return null;
}
