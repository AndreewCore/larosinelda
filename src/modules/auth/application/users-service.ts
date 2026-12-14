import { can } from "@/modules/auth/domain/policy";
import type { SessionUser } from "@/modules/auth/domain/session-user";
import {
  SAFEGUARD_MESSAGE,
  deactivationViolation,
  passwordResetViolation,
  roleChangeViolation,
  type SafeguardViolation,
} from "@/modules/auth/domain/user-safeguards";
import type { DbExecutor, Tx } from "@/shared/db/client";
import type { UnitOfWork } from "@/shared/db/uow";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/shared/errors";
import type {
  Clock,
  PasswordHasher,
  SessionRepository,
  SessionTokens,
  TemporaryPasswordSource,
  UserAdminRepository,
  UserSummary,
} from "./ports";
import type { ChangePasswordInput, CreateUserInput, UpdateUserInput } from "./users.dto";

export type UsersServiceDeps = {
  db: DbExecutor;
  uow: UnitOfWork;
  repository: (executor: DbExecutor) => UserAdminRepository;
  sessions: (executor: DbExecutor) => SessionRepository;
  hasher: PasswordHasher;
  tokens: Pick<SessionTokens, "hash">;
  clock: Clock;
  temporaryPassword: TemporaryPasswordSource;
};

/** A temporary password travels only in the response that creates it, once (D-043). */
export type WithTemporaryPassword = { user: UserSummary; temporaryPassword: string };

/**
 * User management and one's own password (D-043). Users are never deleted,
 * only deactivated. Every write is one unit of work that re-reads what the
 * safeguards depend on, so concurrent administrators cannot break them.
 * Hashing (scrypt, tens of ms) happens before the transaction to keep it short.
 */
export class UsersService {
  constructor(private readonly deps: UsersServiceDeps) {}

  /** Every user, for /admin/usuarios. */
  list(): Promise<UserSummary[]> {
    return this.deps.repository(this.deps.db).list();
  }

  /** Creates a user with a temporary password that must be changed on first login. */
  async create(input: CreateUserInput, actor: SessionUser): Promise<WithTemporaryPassword> {
    const temporaryPassword = this.deps.temporaryPassword();
    const passwordHash = await this.deps.hasher.hash(temporaryPassword);
    const user = await this.deps.uow.write(async (tx) => {
      const repo = this.deps.repository(tx);
      await assertStillAdmin(repo, actor);
      const id = await repo.insert({ ...input, passwordHash, mustChangePassword: true, now: this.deps.clock.now() });
      if (id === null) throw new ConflictError("EMAIL_TAKEN", "Ya existe un usuario con ese correo.");
      return summaryOf(repo, id);
    });
    return { user, temporaryPassword };
  }

  /**
   * Changes name, role or active state. Deactivating closes the user's
   * sessions in the same transaction; a role change needs no session change
   * because every request reads the role from the database.
   */
  update(id: number, input: UpdateUserInput, actor: SessionUser): Promise<UserSummary> {
    return this.deps.uow.write(async (tx) => {
      const repo = this.deps.repository(tx);
      await assertStillAdmin(repo, actor);
      const target = await findOrThrow(repo, id);
      const otherAdmins = await repo.countOtherActiveAdmins(id);
      if (input.role !== undefined) throwIf(roleChangeViolation(actor.id, target, input.role, otherAdmins));
      if (input.active === false && target.active) {
        // The admin count must see the role this same request may be setting.
        throwIf(deactivationViolation(actor.id, { ...target, role: input.role ?? target.role }, otherAdmins));
      }
      await repo.update(id, input, this.deps.clock.now());
      if (input.active === false) await this.deps.sessions(tx).deleteByUser(id);
      return summaryOf(repo, id);
    });
  }

  /** Gives `id` a new temporary password, to be changed on next login, and closes their sessions. */
  async resetPassword(id: number, actor: SessionUser): Promise<WithTemporaryPassword> {
    const temporaryPassword = this.deps.temporaryPassword();
    const passwordHash = await this.deps.hasher.hash(temporaryPassword);
    const user = await this.deps.uow.write(async (tx) => {
      const repo = this.deps.repository(tx);
      await assertStillAdmin(repo, actor);
      throwIf(passwordResetViolation(actor.id, await findOrThrow(repo, id)));
      await repo.setPassword(id, passwordHash, true, this.deps.clock.now());
      await this.deps.sessions(tx).deleteByUser(id);
      return summaryOf(repo, id);
    });
    return { user, temporaryPassword };
  }

  /**
   * Replaces the signed-in user's password and closes their other sessions
   * (the one of `currentToken`, this request's cookie, is kept). The current password is asked for, except
   * when replacing a temporary one right after logging in with it. The new
   * one may not equal the current one, so a temporary password cannot be kept.
   */
  async changeOwnPassword(user: SessionUser, currentToken: string, input: ChangePasswordInput): Promise<void> {
    const { hasher } = this.deps;
    const stored = await this.deps.repository(this.deps.db).findById(user.id);
    if (!stored || !stored.active) throw new ForbiddenError();
    if (!stored.mustChangePassword) {
      const currentOk = input.currentPassword ? await hasher.verify(input.currentPassword, stored.passwordHash) : false;
      if (!currentOk) throw new ValidationError([{ path: "currentPassword", message: "La contraseña actual no es correcta." }]);
    }
    if (await hasher.verify(input.newPassword, stored.passwordHash)) {
      throw new ValidationError([{ path: "newPassword", message: "La nueva contraseña debe ser distinta de la actual." }]);
    }
    const passwordHash = await hasher.hash(input.newPassword);
    await this.deps.uow.write(async (tx: Tx) => {
      await this.deps.repository(tx).setPassword(user.id, passwordHash, false, this.deps.clock.now());
      await this.deps.sessions(tx).deleteByUser(user.id, this.deps.tokens.hash(currentToken));
    });
  }
}

/** The actor's permission was checked before the transaction; re-check it inside, where it cannot change. */
async function assertStillAdmin(repo: UserAdminRepository, actor: SessionUser): Promise<void> {
  const current = await repo.findById(actor.id);
  if (!current || !current.active || !can(current.role, "users.manage")) throw new ForbiddenError();
}

/** The user `id`, or 404. */
async function findOrThrow(repo: UserAdminRepository, id: number) {
  const user = await repo.findById(id);
  if (!user) throw new NotFoundError("El usuario no existe.");
  return user;
}

/** The listed form of user `id`, read in the same transaction that changed it. */
async function summaryOf(repo: UserAdminRepository, id: number): Promise<UserSummary> {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- the hash never leaves the service
  const { passwordHash, ...user } = await findOrThrow(repo, id);
  return user;
}

/** Turns a safeguard violation into a 409 with its code. */
function throwIf(violation: SafeguardViolation | null): void {
  if (violation) throw new ConflictError(violation, SAFEGUARD_MESSAGE[violation]);
}
