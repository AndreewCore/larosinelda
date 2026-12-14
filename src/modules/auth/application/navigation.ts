import { can } from "@/modules/auth/domain/policy";
import type { Role } from "@/modules/auth/domain/roles";
import type { SessionUser } from "@/modules/auth/domain/session-user";

/** «Mi cuenta», for every role (D-043). */
export const ACCOUNT_PATH = "/cuenta";
/** «Elige tu contraseña»: where a temporary password sends the user from every staff page (D-043). */
export const CHOOSE_PASSWORD_PATH = "/cuenta/contrasena";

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

/** After login: «Elige tu contraseña» while the password is temporary (D-043), else resolvePostLoginPath. */
export function postLoginPath(user: Pick<SessionUser, "role" | "mustChangePassword">, requested: string | undefined): string {
  return user.mustChangePassword ? CHOOSE_PASSWORD_PATH : resolvePostLoginPath(user.role, requested);
}
