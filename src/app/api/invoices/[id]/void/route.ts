import { VoidInvoiceSchema } from "@/modules/billing/application/billing.dto";
import { requirePermission } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";
import { handleRoute, parseIdParam, parseJsonBody } from "@/shared/http";

// Literal on purpose: Next reads it statically. Must equal CHECKOUT_MAX_DURATION_S (tests/unit/limits.test.ts).
export const maxDuration = 30;

/**
 * POST /api/invoices/:id/void — voids an invoice with a mandatory reason
 * (administrators, ARCHITECTURE §10): invoice and sale become VOIDED and every
 * SALE_OUT is returned to stock, all in one transaction. A second void is 409
 * INVOICE_ALREADY_VOIDED and writes nothing.
 */
export const POST = handleRoute(async (request, ctx: RouteContext<"/api/invoices/[id]/void">) => {
  const user = await requirePermission("invoices.void");
  const id = parseIdParam((await ctx.params).id, "La factura no existe.");
  const input = await parseJsonBody(request, VoidInvoiceSchema);
  return Response.json(await getContainer().billing.void(id, input, user.id));
});
