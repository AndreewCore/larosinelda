import { UpdateSupplySchema } from "@/modules/inventory/application/inventory.dto";
import { requirePermission } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";
import { handleRoute, parseIdParam, parseJsonBody } from "@/shared/http";

/** GET /api/inventory/supplies/:id — one supply, active or not (staff). */
export const GET = handleRoute(async (_request, ctx: RouteContext<"/api/inventory/supplies/[id]">) => {
  await requirePermission("inventory.read");
  const id = parseIdParam((await ctx.params).id, "El insumo no existe.");
  return Response.json({ supply: await getContainer().inventory.getSupply(id) });
});

/**
 * PATCH /api/inventory/supplies/:id — renames, changes the minimum or
 * (de)activates a supply (administrators). Stock never changes here: only
 * through entries and sales, each with its movement. There is no DELETE.
 */
export const PATCH = handleRoute(async (request, ctx: RouteContext<"/api/inventory/supplies/[id]">) => {
  await requirePermission("inventory.manage");
  const id = parseIdParam((await ctx.params).id, "El insumo no existe.");
  const input = await parseJsonBody(request, UpdateSupplySchema);
  return Response.json({ supply: await getContainer().inventory.updateSupply(id, input) });
});
