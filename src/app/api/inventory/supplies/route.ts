import { CreateSupplySchema } from "@/modules/inventory/application/inventory.dto";
import { requirePermission } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";
import { handleRoute, parseJsonBody } from "@/shared/http";

/** GET /api/inventory/supplies — every supply with its stock and minimum (staff; read fresh). */
export const GET = handleRoute(async () => {
  await requirePermission("inventory.read");
  return Response.json({ supplies: await getContainer().inventory.listSupplies() });
});

/** POST /api/inventory/supplies — creates a supply, with its opening stock as an INITIAL movement (administrators). */
export const POST = handleRoute(async (request) => {
  const user = await requirePermission("inventory.manage");
  const input = await parseJsonBody(request, CreateSupplySchema);
  return Response.json({ supply: await getContainer().inventory.createSupply(input, user.id) }, { status: 201 });
});
