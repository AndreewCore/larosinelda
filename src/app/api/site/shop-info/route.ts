import { UpdateShopInfoSchema } from "@/modules/site/application/site.dto";
import { requirePermission } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";
import { handleRoute, parseJsonBody } from "@/shared/http";

/** GET /api/site/shop-info — the shop's public information with its concurrency token (administrators). */
export const GET = handleRoute(async () => {
  await requirePermission("site.manage");
  return Response.json({ shopInfo: await getContainer().site.getShopInfo() });
});

/** PUT /api/site/shop-info — replaces the shop's public information (administrators, M8). */
export const PUT = handleRoute(async (request) => {
  const user = await requirePermission("site.manage");
  const input = await parseJsonBody(request, UpdateShopInfoSchema);
  return Response.json({ shopInfo: await getContainer().site.updateShopInfo(input, user.id) });
});
