/**
 * Myriad Pro Bold, the brand's mandatory typeface (Guía visual, D-018). It is
 * commercial and this repository is public, so the file is never versioned:
 * it is served from this project's own public Blob store at a fixed pathname
 * (`pnpm upload:brand-font`). The URL is public, not a secret.
 */
export const BRAND_FONT_PATHNAME = "brand/fonts/myriad-pro-bold.woff2";

/** Where the store serves it (CORS `*`); repeated in the `@font-face` of globals.css (a test keeps both equal). */
export const BRAND_FONT_URL = "https://e7y17tw6neuks65z.public.blob.vercel-storage.com/brand/fonts/myriad-pro-bold.woff2";
