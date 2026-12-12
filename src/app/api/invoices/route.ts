import { invoiceQueryFromParams, InvoiceListQuerySchema } from "@/modules/billing/application/billing.dto";
import { requirePermission } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";
import { handleRoute, validate } from "@/shared/http";

/** GET /api/invoices?page=&from=&to=&status=&method=&number= — filtered invoice list, newest first (staff). */
export const GET = handleRoute(async (request) => {
  await requirePermission("invoices.read");
  const query = validate(InvoiceListQuerySchema, invoiceQueryFromParams(new URL(request.url).searchParams));
  return Response.json(await getContainer().billing.list(query));
});
