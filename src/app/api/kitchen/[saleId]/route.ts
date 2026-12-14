import { z } from "zod";
import { KITCHEN_STATUSES } from "@/modules/kitchen/domain/kitchen";
import { requirePermission } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";
import { handleRoute, parseIdParam, parseJsonBody } from "@/shared/http";

/** PATCH body: the state the order moves to, which must be the next one. */
const AdvanceSchema = z.strictObject({ status: z.enum(KITCHEN_STATUSES) });

/**
 * PATCH /api/kitchen/:saleId — moves an order one step on the kitchen screen
 * (cashiers and administrators, D-047). A stale or repeated tap is 409.
 */
export const PATCH = handleRoute(async (request, ctx: RouteContext<"/api/kitchen/[saleId]">) => {
  await requirePermission("kitchen.manage");
  const saleId = parseIdParam((await ctx.params).saleId, "El pedido no existe.");
  const { status } = await parseJsonBody(request, AdvanceSchema);
  return Response.json({ order: await getContainer().kitchen.advance(saleId, status) });
});
