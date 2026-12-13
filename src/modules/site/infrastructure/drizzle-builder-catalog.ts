import { and, asc, eq } from "drizzle-orm";
import { categories, products } from "@/db/schema";
import type { BuilderCatalogRow } from "@/modules/site/domain/ice-cream-builder";
import type { DbExecutor } from "@/shared/db/client";

/**
 * Sellable products (active, in an active category) with their category
 * slug, the identity the ice cream builder matches on (D-038). Read on every
 * request, so a price or an activation changed in the panel shows at once.
 */
export async function listBuilderCatalog(db: DbExecutor): Promise<BuilderCatalogRow[]> {
  return db
    .select({ id: products.id, name: products.name, priceCents: products.priceCents, categorySlug: categories.slug })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .where(and(eq(products.active, true), eq(categories.active, true)))
    .orderBy(asc(categories.sortOrder), asc(categories.name), asc(products.name));
}
