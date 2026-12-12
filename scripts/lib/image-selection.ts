/**
 * Which files of the client's brand archive become web images (D-014). Pure
 * functions over zip entry paths, so the selection is unit-tested without the
 * 1.2 GB archive.
 */

import { slugify } from "../../src/shared/text";

export { slugify };

/**
 * product/art/site go to assets/images (seeded into ImageStorage); decor and
 * icon are part of the page template and go to public/ and src/app (D-031).
 */
export type ImageKind = "product" | "art" | "site" | "decor" | "icon";

/** A zip entry chosen for conversion and where its WebP files go. */
export type SelectedImage = {
  /** Path inside the zip, as `unzip -Z1` lists it. */
  entry: string;
  kind: ImageKind;
  /** Folder below assets/images/<kind>s, e.g. "copa-rosinelda". */
  group: string;
  /** File stem for the outputs, e.g. "p1145962". */
  name: string;
};

const PHOTO_EXTENSIONS = /\.(jpe?g|png)$/i;
const PRODUCT_PHOTOS = /\/FOTOS DE PRODUCTO\/fotografias exportadas\/([^/]+)\/([^/]+)$/;

/**
 * Promotional artworks used for the site and promotions: one per product line,
 * picked from «ARTES FOTOGRÁFICOS» (each is a finished poster with its title).
 * Mocaccino has no exported photo, so its artwork also serves the product.
 */
export const SELECTED_ARTS: Readonly<Record<string, string>> = {
  "ARTES Rosinelda 1ra parte-01.jpg": "copa-frisky",
  "ARTES Rosinelda 1ra parte-02.jpg": "banana-split",
  "ARTES Rosinelda 1ra parte-06.jpg": "copa-rosinelda",
  "ARTES Rosinelda 1ra parte-07.jpg": "frozen-de-sabores",
  "ARTES Rosinelda 2da parte-05.jpg": "crepes",
  "ARTES Rosinelda 2da parte-09.jpg": "mocaccino",
};

/**
 * Site-wide pictures seeded as data (D-031): the product circles of the
 * client's cover, on a transparent background, become the hero of the public
 * site. The finished cover banner is not used: its pink band is outside the
 * official palette (D-018) and its lettering duplicates the page's heading.
 */
export const SELECTED_SITE: Readonly<Record<string, string>> = {
  "PRODUCTOS-03.png": "productos",
};

/** Template decoration (same canvas as the hero): the cover's loose fruits, drawn over its corners. */
export const SELECTED_DECOR: Readonly<Record<string, string>> = {
  "FRUTAS ALTA-03.png": "frutas",
};

/** Square logo of the client's profile picture, turned into the browser and home-screen icons. */
export const SELECTED_ICON: Readonly<Record<string, string>> = {
  "Copia de foto perfil y portada ROSINELDA_Mesa de trabajo 1 copia 3.jpg": "logo",
};

/**
 * True for entries that can be photos at all. macOS resource forks (`._*`,
 * `__MACOSX/`), videos, fonts and PDFs are excluded by name before anything
 * is extracted.
 */
export function isPhotoEntry(entry: string): boolean {
  const base = entry.split("/").pop() ?? "";
  if (entry.includes("__MACOSX/") || base.startsWith("._")) return false;
  return PHOTO_EXTENSIONS.test(base);
}

/** The selection for one entry, or null when it is not used. */
export function selectEntry(entry: string): SelectedImage | null {
  if (!isPhotoEntry(entry)) return null;
  const base = entry.split("/").pop()!;
  const stem = base.replace(PHOTO_EXTENSIONS, "");

  const product = PRODUCT_PHOTOS.exec(entry);
  if (product) {
    // Folders are numbered ("04 copa mix"); the number only orders the shoot.
    return { entry, kind: "product", group: slugify(product[1].replace(/^\d+\s*/, "")), name: slugify(stem) };
  }
  if (base in SELECTED_ARTS) return { entry, kind: "art", group: SELECTED_ARTS[base], name: "arte" };
  if (base in SELECTED_SITE) return { entry, kind: "site", group: SELECTED_SITE[base], name: "principal" };
  if (base in SELECTED_DECOR) return { entry, kind: "decor", group: SELECTED_DECOR[base], name: SELECTED_DECOR[base] };
  if (base in SELECTED_ICON) return { entry, kind: "icon", group: SELECTED_ICON[base], name: SELECTED_ICON[base] };
  return null;
}

/** Every selected entry of a zip listing, in a stable order. */
export function selectEntries(entries: readonly string[]): SelectedImage[] {
  return entries
    .map(selectEntry)
    .filter((s): s is SelectedImage => s !== null)
    .sort((a, b) => `${a.kind}/${a.group}/${a.name}`.localeCompare(`${b.kind}/${b.group}/${b.name}`));
}
