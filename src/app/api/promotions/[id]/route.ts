import { UpdatePromotionSchema } from "@/modules/promotions/application/promotions.dto";
import { requirePermission } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";
import { handleRoute, parseIdParam, parseJsonBody } from "@/shared/http";

/** GET /api/promotions/:id — one promotion (administrators). */
export const GET = handleRoute(async (_request, ctx: RouteContext<"/api/promotions/[id]">) => {
  await requirePermission("site.manage");
  const id = parseIdParam((await ctx.params).id, "La promoción no existe.");
  return Response.json({ promotion: await getContainer().promotions.get(id) });
});

/** PATCH /api/promotions/:id — edits or (de)activates a promotion; there is no DELETE (administrators). */
export const PATCH = handleRoute(async (request, ctx: RouteContext<"/api/promotions/[id]">) => {
  await requirePermission("site.manage");
  const id = parseIdParam((await ctx.params).id, "La promoción no existe.");
  const input = await parseJsonBody(request, UpdatePromotionSchema);
  return Response.json({ promotion: await getContainer().promotions.update(id, input) });
});
