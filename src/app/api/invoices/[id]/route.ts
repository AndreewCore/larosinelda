import { requirePermission } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";
import { handleRoute, parseIdParam } from "@/shared/http";

/** GET /api/invoices/:id — one invoice with its line snapshots, payment and void data (staff). */
export const GET = handleRoute(async (_request, ctx: RouteContext<"/api/invoices/[id]">) => {
  await requirePermission("invoices.read");
  const id = parseIdParam((await ctx.params).id, "La factura no existe.");
  return Response.json({ invoice: await getContainer().billing.get(id) });
});
