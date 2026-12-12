import { CreatePromotionSchema } from "@/modules/promotions/application/promotions.dto";
import { requirePermission } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";
import { handleRoute, parseJsonBody } from "@/shared/http";

/** GET /api/promotions — every promotion, live or not, with the database clock (administrators). */
export const GET = handleRoute(async () => {
  await requirePermission("site.manage");
  return Response.json(await getContainer().promotions.list());
});

/** POST /api/promotions — creates a promotion for the public site (administrators, M8). */
export const POST = handleRoute(async (request) => {
  await requirePermission("site.manage");
  const input = await parseJsonBody(request, CreatePromotionSchema);
  return Response.json({ promotion: await getContainer().promotions.create(input) }, { status: 201 });
});
