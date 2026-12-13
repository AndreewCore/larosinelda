"use client";

import { Pause, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import type { SiteVideo } from "@/modules/site/domain/shop-info";
import { cardClass, pillButtonClass, shadow } from "./site-styles";

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

/**
 * The home page's presentation video (D-037): muted, inline, looping and
 * with only its metadata preloaded. It starts by itself only when the
 * visitor has not asked for reduced motion; otherwise the poster stays until
 * they press «Reproducir». The button pauses and resumes it at any time
 * (WCAG 2.2.2), and its name always says what it will do. `hero` (D-039)
 * fills the home page's opening block behind its text, with the button at
 * the bottom left, clear of the floating WhatsApp button.
 */
export function PresentationVideo({ video, label, variant = "card" }: { video: SiteVideo; label: string; variant?: "card" | "hero" }) {
  const hero = variant === "hero";
  const ref = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    // React sets `muted` as a property, not always as the attribute; autoplay needs it before play().
    element.muted = true;
    element.defaultMuted = true;
    if (!window.matchMedia(REDUCED_MOTION).matches) {
      // A blocked autoplay just leaves the poster and the «Reproducir» button.
      element.play().catch(() => undefined);
    }
  }, []);

  /** Pauses or resumes; the video's own events keep the button in step. */
  function toggle() {
    const element = ref.current;
    if (!element) return;
    if (element.paused) element.play().catch(() => undefined);
    else element.pause();
  }

  return (
    <figure
      data-testid="presentation-video"
      className={cn(hero ? "absolute inset-0 m-0" : cn(cardClass, shadow.redLarge, "relative m-0 overflow-hidden rounded-[36px] bg-brand-brown"))}
    >
      <video
        ref={ref}
        muted
        playsInline
        loop
        preload="metadata"
        poster={video.posterUrl}
        aria-label={label}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        className={cn("block w-full object-cover", hero ? "absolute inset-0 -z-20 h-full" : "aspect-video")}
      >
        <source src={video.webmUrl} type="video/webm" />
        <source src={video.mp4Url} type="video/mp4" />
      </video>
      <button
        type="button"
        onClick={toggle}
        data-testid="video-toggle"
        className={cn(
          pillButtonClass("white"),
          "absolute z-10 min-h-11 px-4 text-sm",
          hero ? "bottom-4 left-4 sm:bottom-6 sm:left-6" : "right-3 bottom-3 sm:right-5 sm:bottom-5",
        )}
      >
        {playing ? <Pause className="size-4" fill="currentColor" aria-hidden /> : <Play className="size-4" fill="currentColor" aria-hidden />}
        {playing ? "Pausar el vídeo" : "Reproducir el vídeo"}
      </button>
    </figure>
  );
}
