import { UpdateProductSchema } from "@/modules/catalog/application/catalog.dto";
import { requirePermission } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";
import { handleRoute, parseIdParam, parseJsonBody } from "@/shared/http";

/** GET /api/catalog/products/:id — one product, active or not (staff). */
export const GET = handleRoute(async (_request, ctx: RouteContext<"/api/catalog/products/[id]">) => {
  await requirePermission("catalog.read");
  const id = parseIdParam((await ctx.params).id, "El producto no existe.");
  return Response.json({ product: await getContainer().catalog.getProduct(id) });
});

/**
 * PATCH /api/catalog/products/:id — edits or (de)activates a product
 * (administrators). There is no DELETE: sales keep referencing products.
 */
export const PATCH = handleRoute(async (request, ctx: RouteContext<"/api/catalog/products/[id]">) => {
  await requirePermission("catalog.manage");
  const id = parseIdParam((await ctx.params).id, "El producto no existe.");
  const input = await parseJsonBody(request, UpdateProductSchema);
  return Response.json({ product: await getContainer().catalog.updateProduct(id, input) });
});
