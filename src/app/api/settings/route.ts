import { UpdateSettingsSchema } from "@/modules/settings/application/settings.dto";
import { requirePermission, requireUser } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";
import { handleRoute, parseJsonBody } from "@/shared/http";

/** GET /api/settings — current IVA rate and version; any staff member (the POS needs it). */
export const GET = handleRoute(async () => {
  await requireUser();
  return Response.json({ settings: await getContainer().settings.get() });
});

/** PUT /api/settings — changes the IVA rate (administrators, R5). */
export const PUT = handleRoute(async (request) => {
  const user = await requirePermission("settings.manage");
  const input = await parseJsonBody(request, UpdateSettingsSchema);
  return Response.json({ settings: await getContainer().settings.updateIva(input, user.id) });
});
