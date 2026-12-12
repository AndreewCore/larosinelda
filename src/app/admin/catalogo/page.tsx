import Link from "next/link";
import { Suspense } from "react";
import { Pencil, Plus, Tags } from "lucide-react";
import { ProductImage } from "@/components/catalog/product-image";
import { StatusBadge } from "@/components/catalog/status-badge";
import { AccessDenied } from "@/components/staff/access-denied";
import { PageBanner } from "@/components/staff/page-banner";
import { PageSkeleton } from "@/components/staff/page-skeleton";
import { Button } from "@/components/ui/button";
import type { Product } from "@/modules/catalog/application/ports";
import { getPageAccess } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";
import { Money } from "@/shared/money";

export const metadata = { title: "Catálogo · La Rosinelda" };

/** /admin/catalogo — every product, active or not, grouped by category (administrators). */
export default function CatalogPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <CatalogAdmin />
    </Suspense>
  );
}

/** Groups products by category, keeping the repository's order. */
function byCategory(products: Product[]) {
  const groups = new Map<number, { name: string; active: boolean; products: Product[] }>();
  for (const p of products) {
    const group = groups.get(p.categoryId) ?? { name: p.categoryName, active: p.categoryActive, products: [] };
    group.products.push(p);
    groups.set(p.categoryId, group);
  }
  return [...groups.entries()];
}

/** Reads the catalogue from the database on every request (no cache: price changes show at once). */
async function CatalogAdmin() {
  const { user, allowed } = await getPageAccess(["ADMIN"], "/admin/catalogo");
  if (!allowed) return <AccessDenied user={user} area="el catálogo" />;
  const products = await getContainer().catalog.listProducts("all");

  return (
    <>
      <PageBanner title="Catálogo">
        {products.length} productos. Los cambios se reflejan de inmediato en la caja.
      </PageBanner>
      <div className="mb-6 flex flex-wrap gap-2">
        <Button asChild size="lg">
          <Link href="/admin/catalogo/nuevo">
            <Plus aria-hidden />
            Nuevo producto
          </Link>
        </Button>
        <Button asChild size="lg" variant="outline">
          <Link href="/admin/catalogo/categorias">
            <Tags aria-hidden />
            Categorías
          </Link>
        </Button>
      </div>
      <div className="space-y-8">
        {byCategory(products).map(([id, group]) => (
          <section key={id} aria-labelledby={`category-${id}`}>
            <div className="mb-3 flex items-center gap-2">
              <h2 id={`category-${id}`} className="text-lg font-bold">
                {group.name}
              </h2>
              {group.active ? null : <StatusBadge active={false} inactiveLabel="Categoría inactiva" />}
            </div>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {group.products.map((p) => (
                <li key={p.id} data-testid="product-row" data-product={p.name} className="flex min-w-0 gap-3 rounded-xl border border-border bg-card p-3">
                  <ProductImage src={p.imageUrl} alt={p.name} className="w-24 shrink-0" sizes="96px" />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <p className="truncate font-semibold">{p.name}</p>
                    <p className="text-lg font-bold" data-testid="product-price">
                      {Money.fromCents(p.priceCents).format()}
                    </p>
                    <div className="mt-auto flex items-center justify-between gap-2">
                      <StatusBadge active={p.active} />
                      <Link
                        href={`/admin/catalogo/${p.id}`}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm font-semibold text-brand-brown underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                        aria-label={`Editar ${p.name}`}
                      >
                        <Pencil className="size-4" aria-hidden />
                        Editar
                      </Link>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
