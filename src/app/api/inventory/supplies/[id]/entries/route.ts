import { StockEntrySchema } from "@/modules/inventory/application/inventory.dto";
import { requirePermission } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";
import { handleRoute, parseIdParam, parseJsonBody } from "@/shared/http";

/** POST /api/inventory/supplies/:id/entries — records a delivery (IN movement with its reason; administrators). */
export const POST = handleRoute(async (request, ctx: RouteContext<"/api/inventory/supplies/[id]/entries">) => {
  const user = await requirePermission("inventory.manage");
  const id = parseIdParam((await ctx.params).id, "El insumo no existe.");
  const input = await parseJsonBody(request, StockEntrySchema);
  return Response.json(await getContainer().inventory.receiveStock(id, input, user.id), { status: 201 });
});
