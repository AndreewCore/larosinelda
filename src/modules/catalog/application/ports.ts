import type { ProductFields } from "@/modules/catalog/domain/product";

export type Category = {
  id: number;
  name: string;
  slug: string;
  active: boolean;
  sortOrder: number;
};

/** A product with what lists and the POS need to show it. */
export type Product = ProductFields & {
  id: number;
  version: number;
  categoryName: string;
  categoryActive: boolean;
  updatedAt: number;
};

export type CategoryWithCount = Category & { productCount: number };

/** Catalogue persistence. Bound to the database for reads or to a transaction for writes. */
export interface CatalogRepository {
  listCategories(): Promise<CategoryWithCount[]>;
  findCategory(id: number): Promise<Category | null>;
  /** A category whose (case-insensitive) name or, if given, slug matches, other than `excludeId`. */
  findCategoryClash(name: string, slug: string | null, excludeId?: number): Promise<Category | null>;
  insertCategory(data: Omit<Category, "id">): Promise<number>;
  updateCategory(id: number, changes: Partial<Omit<Category, "id" | "slug">>): Promise<number>;

  /** Products ordered by category then name; `sellableOnly` keeps active products of active categories. */
  listProducts(options: { sellableOnly: boolean }): Promise<Product[]>;
  findProduct(id: number): Promise<Product | null>;
  /** A product of `categoryId` with the same (case-insensitive) name, other than `excludeId`. */
  findProductClash(categoryId: number, name: string, excludeId?: number): Promise<{ id: number } | null>;
  insertProduct(data: ProductFields): Promise<number>;
  /**
   * Applies `changes` only if the row is still at `expectedVersion`; bumps
   * the version when asked. Returns the number of rows updated (0 or 1).
   */
  updateProduct(id: number, expectedVersion: number, changes: Partial<ProductFields>, bumpVersion: boolean): Promise<number>;
}
