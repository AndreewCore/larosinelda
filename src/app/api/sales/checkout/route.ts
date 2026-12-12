import { requirePermission } from "@/shared/auth/dal";
import { handleRoute } from "@/shared/http";

// Literal on purpose: Next reads it statically. Must equal CHECKOUT_MAX_DURATION_S (tests/unit/limits.test.ts).
export const maxDuration = 30;

/** POST /api/sales/checkout — placeholder until the checkout lands later in this phase. */
export const POST = handleRoute(async () => {
  await requirePermission("sales.checkout");
  return Response.json({ error: { code: "NOT_IMPLEMENTED", message: "El cobro aún no está disponible." } }, { status: 501 });
});
