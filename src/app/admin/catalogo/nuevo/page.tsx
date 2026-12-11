import { Suspense } from "react";
import { ProductForm } from "@/components/catalog/product-form";
import { AccessDenied } from "@/components/staff/access-denied";
import { PageBanner } from "@/components/staff/page-banner";
import { PageSkeleton } from "@/components/staff/page-skeleton";
import { Card, CardContent } from "@/components/ui/card";
import { getPageAccess } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";

export const metadata = { title: "Nuevo producto · La Rosinelda" };

/** /admin/catalogo/nuevo — product creation form (administrators). */
export default function NewProductPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewProduct />
    </Suspense>
  );
}

/** Checks access, then loads the categories the form offers. */
async function NewProduct() {
  const { user, allowed } = await getPageAccess(["ADMIN"], "/admin/catalogo/nuevo");
  if (!allowed) return <AccessDenied user={user} area="el catálogo" />;
  const categories = await getContainer().catalog.listCategories();
  return (
    <>
      <PageBanner title="Nuevo producto" />
      <Card>
        <CardContent>
          <ProductForm categories={categories} />
        </CardContent>
      </Card>
    </>
  );
}
