import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { RecipeEditor } from "@/components/inventory/recipe-editor";
import { AccessDenied } from "@/components/staff/access-denied";
import { PageBanner } from "@/components/staff/page-banner";
import { PageSkeleton } from "@/components/staff/page-skeleton";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getPageAccess } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";
import { NotFoundError } from "@/shared/errors";
import { parseIdParam } from "@/shared/http";

export const metadata = { title: "Receta · La Rosinelda" };

/** /admin/catalogo/:id/receta — the supplies one unit of the product consumes (administrators). */
export default function RecipePage({ params }: PageProps<"/admin/catalogo/[id]/receta">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Recipe params={params} />
    </Suspense>
  );
}

/** Resolves the id inside <Suspense>, checks access and loads the recipe and the supply list. */
async function Recipe({ params }: { params: Promise<{ id: string }> }) {
  const { id: raw } = await params;
  const { user, allowed } = await getPageAccess(["ADMIN"], `/admin/catalogo/${raw}/receta`);
  if (!allowed) return <AccessDenied user={user} area="las recetas" />;
  const { inventory } = getContainer();
  let recipe;
  try {
    recipe = await inventory.getRecipe(parseIdParam(raw));
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
  const supplies = await inventory.listSupplies();

  return (
    <>
      <PageBanner title={`Receta: ${recipe.product.name}`}>{recipe.product.categoryName}</PageBanner>
      <Link
        href={`/admin/catalogo/${recipe.product.id}`}
        className="mb-4 inline-flex items-center gap-1 rounded-md px-2 py-1 font-semibold text-brand-brown underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <ArrowLeft className="size-4" aria-hidden />
        Volver al producto
      </Link>
      <Card className="max-w-3xl">
        <CardHeader>
          <CardTitle>
            <h2>Insumos por unidad vendida</h2>
          </CardTitle>
          <CardDescription>Cada venta de este producto descontará estas cantidades del inventario.</CardDescription>
        </CardHeader>
        <CardContent>
          <RecipeEditor
            productId={recipe.product.id}
            version={recipe.product.version}
            supplies={supplies.map((s) => ({ id: s.id, name: s.name, unit: s.unit, active: s.active }))}
            initial={recipe.items.map((i) => ({ supplyId: i.supplyId, quantity: i.quantity }))}
          />
        </CardContent>
      </Card>
    </>
  );
}
