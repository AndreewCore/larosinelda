/**
 * Shape of assets/images/manifest.json, written by scripts/prepare-images.ts
 * and read by the seed to upload the catalogue pictures (D-014).
 */

/** Output widths in px: 1600 for large views, 480 for cards and lists. */
export const IMAGE_WIDTHS = [1600, 480] as const;
export type ImageWidth = (typeof IMAGE_WIDTHS)[number];

export type ManifestVariant = {
  /** Path relative to assets/images. */
  path: string;
  width: number;
  height: number;
  bytes: number;
};

export type ManifestImage = {
  /** Stable id, e.g. "products/copa-rosinelda/p1145962". */
  id: string;
  kind: "product" | "art" | "site";
  /** Product line or use, e.g. "copa-rosinelda". */
  group: string;
  /** Entry of the client archive it came from. */
  source: string;
  variants: Record<ImageWidth, ManifestVariant>;
};

export type ImageManifest = { widths: ImageWidth[]; images: ManifestImage[] };
