import { checkoutRequestSchema, idempotencyKeySchema } from "@/modules/sales/application/checkout.dto";
import { requirePermission } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";
import { handleRoute, parseJsonBody, validate } from "@/shared/http";

// Literal on purpose: Next reads it statically. Must equal CHECKOUT_MAX_DURATION_S (tests/unit/limits.test.ts).
export const maxDuration = 30;

/**
 * POST /api/sales/checkout — one simulated payment attempt (ARCHITECTURE §5).
 * The POS generates the Idempotency-Key once per attempt and resends it with
 * the same body on a timeout, so a double tap or a retry never sells twice.
 */
export const POST = handleRoute(async (request) => {
  const startedAtMs = Date.now();
  const user = await requirePermission("sales.checkout");
  const idempotencyKey = validate(idempotencyKeySchema, request.headers.get("idempotency-key") ?? undefined);
  const body = await parseJsonBody(request, checkoutRequestSchema);
  const result = await getContainer().checkout.checkout({ idempotencyKey, request: body, cashierId: user.id, startedAtMs });
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (result.replayed) headers.set("Idempotent-Replayed", "true");
  if (result.retryAfterS !== undefined) headers.set("Retry-After", String(result.retryAfterS));
  return Response.json(result.body, { status: result.status, headers });
});
