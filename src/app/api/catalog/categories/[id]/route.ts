import { UpdateCategorySchema } from "@/modules/catalog/application/catalog.dto";
import { requirePermission } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";
import { handleRoute, parseIdParam, parseJsonBody } from "@/shared/http";

/** PATCH /api/catalog/categories/:id — renames, reorders or (de)activates (administrators). */
export const PATCH = handleRoute(async (request, ctx: RouteContext<"/api/catalog/categories/[id]">) => {
  await requirePermission("catalog.manage");
  const id = parseIdParam((await ctx.params).id, "La categoría no existe.");
  const input = await parseJsonBody(request, UpdateCategorySchema);
  return Response.json({ category: await getContainer().catalog.updateCategory(id, input) });
});
