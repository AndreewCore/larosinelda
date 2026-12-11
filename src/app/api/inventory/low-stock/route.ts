import { requirePermission } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";
import { handleRoute } from "@/shared/http";

/** GET /api/inventory/low-stock — active supplies at or below their minimum, most urgent first (staff). */
export const GET = handleRoute(async () => {
  await requirePermission("inventory.read");
  return Response.json({ supplies: await getContainer().inventory.lowStock() });
});
