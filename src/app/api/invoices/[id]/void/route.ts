import { requirePermission } from "@/shared/auth/dal";
import { handleRoute, parseIdParam } from "@/shared/http";

// Literal on purpose: Next reads it statically. Must equal CHECKOUT_MAX_DURATION_S (tests/unit/limits.test.ts).
export const maxDuration = 30;

/**
 * POST /api/invoices/:id/void — voiding with a reason is phase 5 (M4). Until
 * then it is guarded like every route and answers 501, writing nothing.
 */
export const POST = handleRoute(async (_request, ctx: RouteContext<"/api/invoices/[id]/void">) => {
  await requirePermission("invoices.void");
  parseIdParam((await ctx.params).id, "La factura no existe.");
  return Response.json(
    { error: { code: "NOT_IMPLEMENTED", message: "La anulación de facturas llega en la fase 5." } },
    { status: 501 },
  );
});
