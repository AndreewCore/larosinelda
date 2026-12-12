import { Suspense } from "react";
import { CategoryManager } from "@/components/catalog/category-manager";
import { AccessDenied } from "@/components/staff/access-denied";
import { PageBanner } from "@/components/staff/page-banner";
import { PageSkeleton } from "@/components/staff/page-skeleton";
import { getPageAccess } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";

export const metadata = { title: "Categorías · La Rosinelda" };

/** /admin/catalogo/categorias — create and (de)activate categories (administrators). */
export default function CategoriesPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Categories />
    </Suspense>
  );
}

/** Checks access and lists the categories with their product counts. */
async function Categories() {
  const { user, allowed } = await getPageAccess(["ADMIN"], "/admin/catalogo/categorias");
  if (!allowed) return <AccessDenied user={user} area="el catálogo" />;
  const categories = await getContainer().catalog.listCategories();
  return (
    <>
      <PageBanner title="Categorías">Una categoría inactiva oculta todos sus productos en la caja.</PageBanner>
      <CategoryManager categories={categories} />
    </>
  );
}
