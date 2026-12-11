import Image from "next/image";
import { cn } from "@/lib/utils";

/** Intrinsic proportions of `public/brand/rosinelda-logo.svg` (viewBox 2272 × 2364). */
const LOGO_RATIO = 2364 / 2272;

/** Accessible name of the logo: the brand plus the tagline that is drawn as artwork. */
export const BRAND_LOGO_ALT = "La Rosinelda · heladería, frutería, cafetería · desde 1988";

type BrandLogoProps = {
  /** Rendered width in CSS pixels; the height follows the logo's proportions. */
  width?: number;
  /** Preload it when it is the largest element above the fold (e.g. the login card). */
  preload?: boolean;
  className?: string;
};

/**
 * The only component that renders the official La Rosinelda logo. "Rosinelda"
 * is lettering of the logo, never a text font, so it is always shown as this image.
 */
export function BrandLogo({ width = 160, preload = false, className }: BrandLogoProps) {
  return (
    <Image
      src="/brand/rosinelda-logo.svg"
      alt={BRAND_LOGO_ALT}
      width={width}
      height={Math.round(width * LOGO_RATIO)}
      preload={preload}
      data-testid="brand-logo"
      className={cn("h-auto select-none", className)}
    />
  );
}
