import { CreateUserSchema } from "@/modules/auth/application/users.dto";
import { requirePermission } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";
import { NO_STORE, handleRoute, parseJsonBody } from "@/shared/http";

/** GET /api/users — every staff account, without hashes (administrators, D-043). */
export const GET = handleRoute(async () => {
  await requirePermission("users.manage");
  return Response.json({ users: await getContainer().users.list() }, NO_STORE);
});

/**
 * POST /api/users — creates an account with a server-generated temporary
 * password. This response is the only place it ever appears (never stored in
 * clear, logged or put in a URL), so it is marked no-store.
 */
export const POST = handleRoute(async (request) => {
  const actor = await requirePermission("users.manage");
  const input = await parseJsonBody(request, CreateUserSchema);
  return Response.json(await getContainer().users.create(input, actor), { ...NO_STORE, status: 201 });
});
