/** The public menu (M8): sellable products grouped by category, in catalogue order. Pure. */
import { isIllustrationUrl } from "@/modules/catalog/domain/product-image";
import { slugify } from "@/shared/text";

export type MenuProduct = { id: number; name: string; description: string | null; priceCents: number; imageUrl: string | null };
export type MenuSection = { categoryId: number; categoryName: string; products: MenuProduct[] };

type SellableProduct = MenuProduct & { categoryId: number; categoryName: string };

/** A product named on the site outside the menu (hero label, highlights), with its category. */
export type FeaturedProduct = MenuProduct & { categoryName: string };

/** The sellable product with `id`, or null when none is chosen or it is not on sale any more. */
export function pickFeatured(products: readonly SellableProduct[], id: number | null): FeaturedProduct | null {
  const product = id === null ? undefined : products.find((p) => p.id === id);
  if (!product) return null;
  const { categoryName, name, description, priceCents, imageUrl } = product;
  return { id: product.id, categoryName, name, description, priceCents, imageUrl };
}

/**
 * Up to `count` products with a photo for the home page's highlights, taken
 * one per category in turn (catalogue order) so a single category does not
 * fill them; `excludeId` (the hero's product) is skipped. Illustrations
 * (D-038) are not photos: the full-bleed tiles keep the client's photos.
 */
export function pickHighlights(menu: readonly MenuSection[], count: number, excludeId: number | null): FeaturedProduct[] {
  const isPhoto = (p: MenuProduct) => p.imageUrl !== null && !isIllustrationUrl(p.imageUrl);
  const queues = menu.map((s) => s.products.filter((p) => isPhoto(p) && p.id !== excludeId).map((p) => ({ ...p, categoryName: s.categoryName })));
  const picked: FeaturedProduct[] = [];
  for (let round = 0; picked.length < count && queues.some((q) => q.length > round); round++) {
    for (const queue of queues) if (queue[round] && picked.length < count) picked.push(queue[round]);
  }
  return picked;
}

/** A promotion as the home page pictures it. */
type PromotionText = { title: string; description: string | null; imageUrl: string | null };

/**
 * The picture of each promotion card (D-039): its own image when the panel
 * gave it one; otherwise the client's photo of a product the promotion names
 * («la segunda Copa Rosinelda» → Copa Rosinelda; the longest name wins),
 * otherwise the next highlight photo. Illustrations are never used, and no
 * photo is repeated while another is left; null when no photo remains.
 */
export function promotionPictures(promotions: readonly PromotionText[], menu: readonly MenuSection[], excludeId: number | null): (string | null)[] {
  const photos = menu
    .flatMap((s) => s.products)
    .filter((p) => p.imageUrl !== null && !isIllustrationUrl(p.imageUrl) && p.id !== excludeId)
    .map((p) => ({ slug: `-${slugify(p.name)}-`, url: p.imageUrl! }))
    .sort((a, b) => b.slug.length - a.slug.length);
  const fallbacks = pickHighlights(menu, Infinity, excludeId).map((p) => p.imageUrl!);
  const used = new Set(promotions.flatMap((p) => (p.imageUrl ? [p.imageUrl] : [])));
  return promotions.map((p) => {
    if (p.imageUrl) return p.imageUrl;
    const text = `-${slugify(`${p.title} ${p.description ?? ""}`)}-`;
    const url = photos.find((photo) => !used.has(photo.url) && text.includes(photo.slug))?.url ?? fallbacks.find((f) => !used.has(f)) ?? null;
    if (url) used.add(url);
    return url;
  });
}

/** Groups products that arrive sorted by category; a category appears once, in first-seen order. */
export function groupMenu(products: readonly SellableProduct[]): MenuSection[] {
  const sections = new Map<number, MenuSection>();
  for (const { categoryId, categoryName, id, name, description, priceCents, imageUrl } of products) {
    let section = sections.get(categoryId);
    if (!section) {
      section = { categoryId, categoryName, products: [] };
      sections.set(categoryId, section);
    }
    section.products.push({ id, name, description, priceCents, imageUrl });
  }
  return [...sections.values()];
}
