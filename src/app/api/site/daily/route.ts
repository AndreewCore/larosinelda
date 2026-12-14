import { UpdateDailySchema } from "@/modules/site/application/site.dto";
import { requirePermission } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";
import { handleRoute, parseJsonBody } from "@/shared/http";

/**
 * PUT /api/site/daily — sets or clears the «Helado del día» (administrators,
 * D-045). The home page reads it on every request, so there is no cache to invalidate.
 */
export const PUT = handleRoute(async (request) => {
  const user = await requirePermission("site.manage");
  const input = await parseJsonBody(request, UpdateDailySchema);
  return Response.json({ daily: await getContainer().site.setDaily(input, user.id) });
});
