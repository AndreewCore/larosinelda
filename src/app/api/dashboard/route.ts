import { dashboardQueryFromParams, DashboardQuerySchema } from "@/modules/dashboard/application/dashboard.dto";
import { requirePermission } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";
import { handleRoute, validate } from "@/shared/http";

/** GET /api/dashboard?day=yyyy-mm-dd — the panel figures of one shop day, today by default (administrators, M6). */
export const GET = handleRoute(async (request) => {
  await requirePermission("dashboard.read");
  const query = validate(DashboardQuerySchema, dashboardQueryFromParams(new URL(request.url).searchParams));
  return Response.json(await getContainer().dashboard.summary(query.day));
});
