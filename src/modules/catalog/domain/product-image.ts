/**
 * Product pictures that are illustrations, not photos (D-038). Pure.
 *
 * The seed stores the ice cream builder's AI-generated illustrations (cut
 * out, transparent background) under this prefix of the image store, so the
 * UI can draw them whole on a brand background instead of cropping them like
 * the client's photos.
 */
export const ILLUSTRATION_PREFIX = "catalog/seed/illustrations/";

/** True when `url` points at a seeded illustration (local /uploads or Blob alike). */
export function isIllustrationUrl(url: string | null): boolean {
  return url !== null && url.includes(`/${ILLUSTRATION_PREFIX}`);
}
