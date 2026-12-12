import { CreateProductSchema, ProductScopeSchema } from "@/modules/catalog/application/catalog.dto";
import { requirePermission } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";
import { handleRoute, parseJsonBody, validate } from "@/shared/http";

/**
 * GET /api/catalog/products?scope=sellable|all — read from the database on
 * every request (never cached), so a price change shows at once (M1).
 * `scope=all` includes inactive products and is for administrators only.
 */
export const GET = handleRoute(async (request) => {
  const scope = validate(ProductScopeSchema, new URL(request.url).searchParams.get("scope") ?? undefined);
  await requirePermission(scope === "all" ? "catalog.manage" : "catalog.read");
  return Response.json({ products: await getContainer().catalog.listProducts(scope) });
});

/** POST /api/catalog/products — creates a product (administrators). */
export const POST = handleRoute(async (request) => {
  await requirePermission("catalog.manage");
  const input = await parseJsonBody(request, CreateProductSchema);
  return Response.json({ product: await getContainer().catalog.createProduct(input) }, { status: 201 });
});
