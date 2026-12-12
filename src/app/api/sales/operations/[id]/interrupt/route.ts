import { requirePermission } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";
import { handleRoute, parseIdParam } from "@/shared/http";

/**
 * POST /api/sales/operations/:id/interrupt — «Cerrar como interrumpida»
 * (administrators, T8): takes over a checkout operation whose lease expired
 * and closes it FAILED/INTERRUPTED without re-running it. A live lease is 409
 * LEASE_ACTIVE; an operation that already ended is 409 OPERATION_ALREADY_CLOSED.
 */
export const POST = handleRoute(async (_request, ctx: RouteContext<"/api/sales/operations/[id]/interrupt">) => {
  await requirePermission("operations.recover");
  const id = parseIdParam((await ctx.params).id, "La operación de cobro no existe.");
  return Response.json(await getContainer().dashboard.closeInterrupted(id));
});
