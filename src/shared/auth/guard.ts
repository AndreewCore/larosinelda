import { can, type Action } from "@/modules/auth/domain/policy";
import type { Role } from "@/modules/auth/domain/roles";
import type { SessionUser } from "@/modules/auth/domain/session-user";
import { AuthenticationError, ForbiddenError, PasswordChangeRequiredError } from "@/shared/errors";

export type RequireUserOptions = {
  /**
   * Accept a user who still has a temporary password (D-043). Only the routes
   * that let them see who they are and replace it pass this.
   */
  allowPendingPasswordChange?: boolean;
};

export type AuthGuard = {
  /** The verified user of this request, or null. */
  getSessionUser(): Promise<SessionUser | null>;
  /**
   * The verified user; throws AuthenticationError (401) without a valid
   * session and PasswordChangeRequiredError (403) while their password is
   * temporary, unless `allowPendingPasswordChange`.
   */
  requireUser(options?: RequireUserOptions): Promise<SessionUser>;
  /** Like requireUser, and throws ForbiddenError (403) if the role is not listed. */
  requireRole(roles: readonly Role[]): Promise<SessionUser>;
  /** Like requireUser, and throws ForbiddenError (403) unless `can(role, action)`. */
  requirePermission(action: Action): Promise<SessionUser>;
};

/**
 * Builds the authorisation checks over two injected functions: how to read
 * the session token and how to resolve it. The server-only DAL plugs in Next's
 * cookies(); integration tests plug in a plain value.
 */
export function createAuthGuard(
  readToken: () => Promise<string | undefined>,
  resolve: (token: string | undefined) => Promise<SessionUser | null>,
): AuthGuard {
  const getSessionUser = async () => resolve(await readToken());

  const requireUser = async (options: RequireUserOptions = {}) => {
    const user = await getSessionUser();
    if (!user) throw new AuthenticationError();
    if (user.mustChangePassword && !options.allowPendingPasswordChange) throw new PasswordChangeRequiredError();
    return user;
  };

  return {
    getSessionUser,
    requireUser,
    requireRole: async (roles) => {
      const user = await requireUser();
      if (!roles.includes(user.role)) throw new ForbiddenError();
      return user;
    },
    requirePermission: async (action) => {
      const user = await requireUser();
      if (!can(user.role, action)) throw new ForbiddenError();
      return user;
    },
  };
}
