import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ProductForm } from "@/components/catalog/product-form";
import { ProductStatusToggle } from "@/components/catalog/product-status-toggle";
import { StatusBadge } from "@/components/catalog/status-badge";
import { AccessDenied } from "@/components/staff/access-denied";
import { PageBanner } from "@/components/staff/page-banner";
import { PageSkeleton } from "@/components/staff/page-skeleton";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getPageAccess } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";
import { NotFoundError } from "@/shared/errors";
import { parseIdParam } from "@/shared/http";

export const metadata = { title: "Editar producto · La Rosinelda" };

/** /admin/catalogo/:id — edit or (de)activate one product (administrators). */
export default function EditProductPage({ params }: PageProps<"/admin/catalogo/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <EditProduct params={params} />
    </Suspense>
  );
}

/** Resolves the id (a runtime value, hence inside <Suspense>), checks access and loads the product. */
async function EditProduct({ params }: { params: Promise<{ id: string }> }) {
  const { id: raw } = await params;
  const { user, allowed } = await getPageAccess(["ADMIN"], `/admin/catalogo/${raw}`);
  if (!allowed) return <AccessDenied user={user} area="el catálogo" />;
  const { catalog } = getContainer();
  let product;
  try {
    product = await catalog.getProduct(parseIdParam(raw));
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
  const categories = await catalog.listCategories();

  return (
    <>
      <PageBanner title={product.name}>
        <span className="inline-flex items-center gap-2">
          Estado: <StatusBadge active={product.active} />
        </span>
      </PageBanner>
      <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
        <Card>
          <CardContent>
            {/* key: a new version remounts the form so it never edits stale values. */}
            <ProductForm key={product.version} categories={categories} product={product} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Disponibilidad</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-muted-foreground">
              {product.active
                ? "Se vende en la caja. Al desactivarlo deja de mostrarse; las ventas anteriores no cambian."
                : "No se muestra en la caja. Actívalo para volver a venderlo."}
            </p>
            <ProductStatusToggle id={product.id} version={product.version} active={product.active} />
          </CardContent>
        </Card>
      </div>
    </>
  );
}
