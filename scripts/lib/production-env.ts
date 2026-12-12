import { blobStoreHost } from "@/shared/images/adapters";

type Env = Record<string, string | undefined>;

/** File the production scripts read (ignored by git through `.env*`). */
export const PRODUCTION_ENV_FILE = ".env.production.local";

export type ProductionCommand = "migrate" | "seed";

const DATABASE_VARS = ["TURSO_DATABASE_URL", "TURSO_AUTH_TOKEN"] as const;
const SEED_VARS = [
  "BLOB_READ_WRITE_TOKEN",
  "BLOB_STORE_ID",
  "SEED_ADMIN_EMAIL",
  "SEED_ADMIN_PASSWORD",
  "SEED_CASHIER_EMAIL",
  "SEED_CASHIER_PASSWORD",
] as const;
const PASSWORD_VARS = ["SEED_ADMIN_PASSWORD", "SEED_CASHIER_PASSWORD"] as const;

/**
 * Problems that must stop `db:migrate:prod` / `seed:prod`, by variable name
 * only: no message ever contains a value. `knownPasswords` are the
 * development and e2e passwords the production ones must not reuse.
 */
export function productionEnvProblems(command: ProductionCommand, env: Env, knownPasswords: ReadonlySet<string>): string[] {
  const required = command === "seed" ? [...DATABASE_VARS, ...SEED_VARS] : [...DATABASE_VARS];
  const problems = required.filter((name) => !env[name]?.trim()).map((name) => `${name} is missing or empty`);

  const url = env.TURSO_DATABASE_URL?.trim();
  // A shell variable wins over the file (node --env-file), so a leftover file: URL would seed a local file.
  if (url && !/^(libsql|https):\/\//.test(url)) problems.push("TURSO_DATABASE_URL must be a remote Turso URL (libsql://…)");
  if (command === "migrate") return problems;

  if (env.BLOB_STORE_ID?.trim() && blobStoreHost(env.BLOB_STORE_ID) === null) problems.push("BLOB_STORE_ID is not a valid Blob store id");
  for (const name of PASSWORD_VARS) {
    const value = env[name];
    if (value && knownPasswords.has(value)) problems.push(`${name} must differ from the development and e2e passwords`);
  }
  if (env.SEED_ADMIN_PASSWORD && env.SEED_ADMIN_PASSWORD === env.SEED_CASHIER_PASSWORD) {
    problems.push("SEED_ADMIN_PASSWORD and SEED_CASHIER_PASSWORD must differ");
  }
  return problems;
}
