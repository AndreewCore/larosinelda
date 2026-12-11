/**
 * Catalogue rules (M1). Pure: no framework, ORM or validation library.
 * Prices are integer cents (R4); `version` lets checkout detect stale quotes (D-011).
 */

/** Highest accepted price: $1,000.00, far above any item of the shop, catches typos. */
export const MAX_PRICE_CENTS = 100_000;

/** Editable fields of a product. */
export type ProductFields = {
  name: string;
  description: string | null;
  categoryId: number;
  priceCents: number;
  imageUrl: string | null;
  active: boolean;
};

/**
 * Fields that change what a sale charges or whether it can happen. A change
 * to any of them bumps `products.version` (DATA_MODEL); description and image
 * do not, so editing them never invalidates a checkout in progress.
 */
export const VERSIONED_FIELDS = ["name", "categoryId", "priceCents", "active"] as const satisfies readonly (keyof ProductFields)[];

/** The subset of `patch` whose values differ from `current`. */
export function changedFields(current: ProductFields, patch: Partial<ProductFields>): Partial<ProductFields> {
  const changes: Partial<ProductFields> = {};
  for (const key of Object.keys(patch) as (keyof ProductFields)[]) {
    if (patch[key] !== undefined && patch[key] !== current[key]) {
      (changes as Record<string, unknown>)[key] = patch[key];
    }
  }
  return changes;
}

/** Whether applying `changes` (already reduced by `changedFields`) must bump the version. */
export function bumpsVersion(changes: Partial<ProductFields>): boolean {
  return VERSIONED_FIELDS.some((field) => field in changes);
}

/**
 * A product can be sold only if it and its category are active. Deactivating
 * a category hides its products from the POS without touching each product.
 */
export function isSellable(product: { active: boolean }, category: { active: boolean }): boolean {
  return product.active && category.active;
}
