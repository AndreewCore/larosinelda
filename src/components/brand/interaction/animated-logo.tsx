"use client";

import { useId } from "react";
import { preload } from "react-dom";
import { cn } from "@/lib/utils";
import { BRAND_LOGO_ALT } from "@/components/brand/brand-logo";

const LOGO_SRC = "/brand/rosinelda-logo.svg";
/** viewBox of the official file (2272 × 2364). */
const VIEW_W = 2272;
const VIEW_H = 2364;

/**
 * Outline of the soft-serve swirl in the logo's own coordinates, measured
 * from its coloured paths with ~15 units of margin: below the lettering
 * (whose lowest point over the cone is y ≈ 516) and above the «desde 1988»
 * band (y ≈ 1600).
 */
const SWIRL_POLYGON =
  "1080,660 1125,660 1135,900 1130,935 1330,935 1400,975 1440,1010 1475,1085 1490,1220 1510,1250 1580,1370 1580,1598 " +
  "752,1598 760,1400 780,1340 830,1290 870,1200 930,1130 990,1060 995,1000 1010,960 1005,840 990,800 1010,760 1040,720";

type AnimatedBrandLogoProps = {
  /** Rendered width in CSS pixels; the height follows the logo's proportions. */
  width?: number;
  className?: string;
};

/**
 * The official logo with its ice-cream swirl animated (Vibe Pack, D-032): it is
 * "served" once on load and sways on hover, focus or touch. Two references to
 * the untouched SVG file are stacked: the logo with the swirl masked out, and
 * the swirl alone, which moves. At rest they compose the exact original, so no
 * colour or shape changes; with prefers-reduced-motion nothing moves (globals.css).
 */
export function AnimatedBrandLogo({ width = 160, className }: AnimatedBrandLogoProps) {
  // useId() contains characters that are not valid in url(#…), so keep it alphanumeric.
  const id = `logo${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  preload(LOGO_SRC, { as: "image" });
  return (
    <svg
      role="img"
      aria-label={BRAND_LOGO_ALT}
      viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
      width={width}
      height={Math.round((width * VIEW_H) / VIEW_W)}
      data-testid="brand-logo"
      className={cn("rosinelda-logo h-auto select-none", className)}
    >
      <defs>
        <clipPath id={`${id}-swirl`}>
          <polygon points={SWIRL_POLYGON} />
        </clipPath>
        <mask id={`${id}-rest`} maskUnits="userSpaceOnUse" x="0" y="0" width={VIEW_W} height={VIEW_H}>
          <rect width={VIEW_W} height={VIEW_H} fill="white" />
          <polygon points={SWIRL_POLYGON} fill="black" />
        </mask>
      </defs>
      <image href={LOGO_SRC} width={VIEW_W} height={VIEW_H} mask={`url(#${id}-rest)`} />
      <g className="rosinelda-swirl" data-testid="logo-swirl">
        <image href={LOGO_SRC} width={VIEW_W} height={VIEW_H} clipPath={`url(#${id}-swirl)`} />
      </g>
    </svg>
  );
}
