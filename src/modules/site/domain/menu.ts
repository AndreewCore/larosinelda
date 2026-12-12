/** The public menu (M8): sellable products grouped by category, in catalogue order. Pure. */

export type MenuProduct = { id: number; name: string; description: string | null; priceCents: number; imageUrl: string | null };
export type MenuSection = { categoryId: number; categoryName: string; products: MenuProduct[] };

type SellableProduct = MenuProduct & { categoryId: number; categoryName: string };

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
