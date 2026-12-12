import { MovementLimitSchema } from "@/modules/inventory/application/inventory.dto";
import { requirePermission } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";
import { handleRoute, parseIdParam, validate } from "@/shared/http";

/** GET /api/inventory/supplies/:id/movements?limit= — append-only history, latest first (staff). */
export const GET = handleRoute(async (request, ctx: RouteContext<"/api/inventory/supplies/[id]/movements">) => {
  await requirePermission("inventory.read");
  const id = parseIdParam((await ctx.params).id, "El insumo no existe.");
  const limit = validate(MovementLimitSchema, new URL(request.url).searchParams.get("limit") ?? undefined);
  return Response.json({ movements: await getContainer().inventory.listMovements(id, limit) });
});
