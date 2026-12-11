/**
 * Official La Rosinelda palette («Guía visual · La Rosinelda», 7 colours of
 * the logo). These are the only brand HEX values in the app; `globals.css`
 * declares the same values as `--brand-*` and a unit test keeps both in sync.
 */
export const BRAND_COLORS = {
  brown: "#61340E",
  brownLight: "#875C38",
  beige: "#D9C090",
  red: "#BB1F34",
  yellow: "#FBD356",
  sky: "#7DCBE3",
  white: "#FFFFFF",
} as const;

export type BrandColor = keyof typeof BRAND_COLORS;

/** CSS custom property that carries each brand colour in `globals.css`. */
export const BRAND_CSS_VARS: Record<BrandColor, string> = {
  brown: "--brand-brown",
  brownLight: "--brand-brown-light",
  beige: "--brand-beige",
  red: "--brand-red",
  yellow: "--brand-yellow",
  sky: "--brand-sky",
  white: "--brand-white",
};
