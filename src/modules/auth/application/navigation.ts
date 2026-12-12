import { can } from "@/modules/auth/domain/policy";
import type { Role } from "@/modules/auth/domain/roles";

/** Landing page of each role after login. */
export function homeFor(role: Role): "/admin" | "/pos" {
  return can(role, "admin.access") ? "/admin" : "/pos";
}

/**
 * Where to send the user after login: the requested staff page if their role
 * may open it, else their home. Only same-site `/admin…` or `/pos…` paths are
 * accepted, which rules out open redirects (`//evil`, `https://…`).
 */
export function resolvePostLoginPath(role: Role, requested: string | undefined): string {
  if (!requested) return homeFor(role);
  const match = /^\/(admin|pos)(?:[/?#][^\\]*)?$/.exec(requested);
  if (!match || requested.startsWith("//")) return homeFor(role);
  const area = match[1] === "admin" ? "admin.access" : "pos.access";
  return can(role, area) ? requested : homeFor(role);
}
