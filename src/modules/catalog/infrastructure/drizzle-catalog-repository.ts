import { and, asc, count, eq, ne, or, sql, type SQL } from "drizzle-orm";
import type { AnySQLiteColumn } from "drizzle-orm/sqlite-core";
import { categories, products } from "@/db/schema";
import { DB_NOW_MS } from "@/db/schema/_columns";
import type { CatalogRepository, Category, CategoryWithCount, Product } from "@/modules/catalog/application/ports";
import type { ProductFields } from "@/modules/catalog/domain/product";
import type { DbExecutor } from "@/shared/db/client";

const productColumns = {
  id: products.id,
  name: products.name,
  description: products.description,
  categoryId: products.categoryId,
  categoryName: categories.name,
  categoryActive: categories.active,
  priceCents: products.priceCents,
  imageUrl: products.imageUrl,
  active: products.active,
  version: products.version,
  updatedAt: products.updatedAt,
};

const categoryColumns = {
  id: categories.id,
  name: categories.name,
  slug: categories.slug,
  active: categories.active,
  sortOrder: categories.sortOrder,
};

/** Case-insensitive equality; SQLite's lower() folds ASCII, which covers the catalogue names. */
function sameText(column: AnySQLiteColumn, value: string): SQL {
  return sql`lower(${column}) = lower(${value})`;
}

/** Catalogue tables through Drizzle; pass a transaction to write inside a unit of work. */
export class DrizzleCatalogRepository implements CatalogRepository {
  constructor(private readonly db: DbExecutor) {}

  async listCategories(): Promise<CategoryWithCount[]> {
    return this.db
      .select({ ...categoryColumns, productCount: count(products.id) })
      .from(categories)
      .leftJoin(products, eq(products.categoryId, categories.id))
      .groupBy(categories.id)
      .orderBy(asc(categories.sortOrder), asc(categories.name));
  }

  async findCategory(id: number): Promise<Category | null> {
    const [row] = await this.db.select(categoryColumns).from(categories).where(eq(categories.id, id)).limit(1);
    return row ?? null;
  }

  async findCategoryClash(name: string, slug: string | null, excludeId?: number): Promise<Category | null> {
    const byName = sameText(categories.name, name);
    const clash = slug === null ? byName : or(eq(categories.slug, slug), byName)!;
    const [row] = await this.db
      .select(categoryColumns)
      .from(categories)
      .where(excludeId === undefined ? clash : and(clash, ne(categories.id, excludeId)))
      .limit(1);
    return row ?? null;
  }

  async insertCategory(data: Omit<Category, "id">): Promise<number> {
    const [row] = await this.db.insert(categories).values(data).returning({ id: categories.id });
    return row.id;
  }

  async updateCategory(id: number, changes: Partial<Omit<Category, "id" | "slug">>): Promise<number> {
    const result = await this.db
      .update(categories)
      .set({ ...changes, updatedAt: DB_NOW_MS })
      .where(eq(categories.id, id))
      .run();
    return result.rowsAffected;
  }

  async listProducts({ sellableOnly }: { sellableOnly: boolean }): Promise<Product[]> {
    const query = this.db.select(productColumns).from(products).innerJoin(categories, eq(categories.id, products.categoryId));
    const filtered = sellableOnly ? query.where(and(eq(products.active, true), eq(categories.active, true))) : query;
    return filtered.orderBy(asc(categories.sortOrder), asc(categories.name), asc(products.name));
  }

  async findProduct(id: number): Promise<Product | null> {
    const [row] = await this.db
      .select(productColumns)
      .from(products)
      .innerJoin(categories, eq(categories.id, products.categoryId))
      .where(eq(products.id, id))
      .limit(1);
    return row ?? null;
  }

  async findProductClash(categoryId: number, name: string, excludeId?: number): Promise<{ id: number } | null> {
    const clash = and(eq(products.categoryId, categoryId), sameText(products.name, name))!;
    const [row] = await this.db
      .select({ id: products.id })
      .from(products)
      .where(excludeId === undefined ? clash : and(clash, ne(products.id, excludeId)))
      .limit(1);
    return row ?? null;
  }

  async insertProduct(data: ProductFields): Promise<number> {
    const [row] = await this.db.insert(products).values(data).returning({ id: products.id });
    return row.id;
  }

  async updateProduct(id: number, expectedVersion: number, changes: Partial<ProductFields>, bumpVersion: boolean): Promise<number> {
    const result = await this.db
      .update(products)
      .set({
        ...changes,
        ...(bumpVersion ? { version: sql`${products.version} + 1` } : {}),
        updatedAt: DB_NOW_MS,
      })
      // Guarded by version so a concurrent edit is never silently overwritten.
      .where(and(eq(products.id, id), eq(products.version, expectedVersion)))
      .run();
    return result.rowsAffected;
  }
}
