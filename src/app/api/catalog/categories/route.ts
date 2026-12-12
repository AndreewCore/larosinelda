import { CreateCategorySchema } from "@/modules/catalog/application/catalog.dto";
import { requirePermission } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";
import { handleRoute, parseJsonBody } from "@/shared/http";

/** GET /api/catalog/categories — every category with its product count (staff). */
export const GET = handleRoute(async () => {
  await requirePermission("catalog.read");
  return Response.json({ categories: await getContainer().catalog.listCategories() });
});

/** POST /api/catalog/categories — creates a category (administrators). */
export const POST = handleRoute(async (request) => {
  await requirePermission("catalog.manage");
  const input = await parseJsonBody(request, CreateCategorySchema);
  return Response.json({ category: await getContainer().catalog.createCategory(input) }, { status: 201 });
});
