import { RecipeSchema } from "@/modules/inventory/application/inventory.dto";
import { requirePermission } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";
import { handleRoute, parseIdParam, parseJsonBody } from "@/shared/http";

/** GET /api/inventory/recipes/:productId — the supplies one unit of the product consumes (staff). */
export const GET = handleRoute(async (_request, ctx: RouteContext<"/api/inventory/recipes/[productId]">) => {
  await requirePermission("inventory.read");
  const id = parseIdParam((await ctx.params).productId, "El producto no existe.");
  return Response.json({ recipe: await getContainer().inventory.getRecipe(id) });
});

/** PUT /api/inventory/recipes/:productId — replaces the recipe and bumps the product version (administrators). */
export const PUT = handleRoute(async (request, ctx: RouteContext<"/api/inventory/recipes/[productId]">) => {
  await requirePermission("inventory.manage");
  const id = parseIdParam((await ctx.params).productId, "El producto no existe.");
  const input = await parseJsonBody(request, RecipeSchema);
  return Response.json({ recipe: await getContainer().inventory.replaceRecipe(id, input) });
});
