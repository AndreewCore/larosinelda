import { z } from "zod";
import { invoiceSequence, settings, users } from "@/db/schema";
import { LoginSchema } from "@/modules/auth/application/login.dto";
import type { PasswordHasher } from "@/modules/auth/application/ports";
import type { Role } from "@/modules/auth/domain/roles";
import type { Database } from "@/shared/db/client";
import { UnitOfWork } from "@/shared/db/uow";

/** IVA of Ecuador in basis points (15 %), the initial value of settings (DATA_MODEL). */
export const DEFAULT_IVA_RATE_BP = 1500;

const password = z.string().min(8, { message: "debe tener al menos 8 caracteres" }).max(256);

/** Seed input from SEED_* environment variables. Secrets never live in the repo. */
export const SeedEnvSchema = z.object({
  SEED_ADMIN_EMAIL: LoginSchema.shape.email,
  SEED_ADMIN_PASSWORD: password,
  SEED_CASHIER_EMAIL: LoginSchema.shape.email,
  SEED_CASHIER_PASSWORD: password,
});

export type SeedConfig = {
  admin: { email: string; password: string };
  cashier: { email: string; password: string };
};

/** Validates SEED_* variables; throws with every problem listed. */
export function seedConfigFromEnv(env: Record<string, string | undefined>): SeedConfig {
  const parsed = SeedEnvSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
    throw new Error(`Invalid seed configuration:\n  ${problems.join("\n  ")}`);
  }
  const e = parsed.data;
  return {
    admin: { email: e.SEED_ADMIN_EMAIL, password: e.SEED_ADMIN_PASSWORD },
    cashier: { email: e.SEED_CASHIER_EMAIL, password: e.SEED_CASHIER_PASSWORD },
  };
}

export type SeedResult = { usersCreated: string[]; settingsCreated: boolean; invoiceSequenceCreated: boolean };

/**
 * Creates the demo admin and cashier, the settings row (IVA 15 %) and the
 * invoice sequence, in one transaction. Idempotent: existing rows are left
 * as they are (a second run neither duplicates nor resets passwords or IVA).
 */
export async function runSeed(database: Database, config: SeedConfig, hasher: PasswordHasher): Promise<SeedResult> {
  const demoUsers: { email: string; name: string; role: Role; password: string }[] = [
    { ...config.admin, name: "Administración", role: "ADMIN" },
    { ...config.cashier, name: "Caja", role: "CASHIER" },
  ];
  // scrypt is slow on purpose: hash before taking the write lock.
  const rows = await Promise.all(
    demoUsers.map(async ({ password: plain, ...user }) => ({ ...user, passwordHash: await hasher.hash(plain) })),
  );

  return new UnitOfWork(database.db).write(async (tx) => {
    const created = await tx.insert(users).values(rows).onConflictDoNothing({ target: users.email }).returning({ email: users.email });
    const s = await tx.insert(settings).values({ id: 1, ivaRateBp: DEFAULT_IVA_RATE_BP }).onConflictDoNothing().returning({ id: settings.id });
    const seq = await tx.insert(invoiceSequence).values({ id: 1 }).onConflictDoNothing().returning({ id: invoiceSequence.id });
    return {
      usersCreated: created.map((u) => u.email),
      settingsCreated: s.length === 1,
      invoiceSequenceCreated: seq.length === 1,
    };
  });
}
