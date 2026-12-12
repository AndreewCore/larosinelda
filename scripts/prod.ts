import { existsSync, readFileSync } from "node:fs";
import { parse } from "dotenv";
import { migrate } from "drizzle-orm/libsql/migrator";
import { E2E_USERS } from "../e2e/support/users";
import { createDatabase } from "@/shared/db/client";
import { PRODUCTION_ENV_FILE, productionEnvProblems, type ProductionCommand } from "./lib/production-env";
import { seedFromEnv } from "./lib/run-seed";

/**
 * `pnpm db:migrate:prod` and `pnpm seed:prod` (D-033). Node loads
 * .env.production.local (`--env-file-if-exists`); this script never loads
 * .env, so a variable missing for production cannot be filled with a
 * development value. Every check names variables, never values.
 */
async function main(): Promise<void> {
  const command = process.argv[2];
  if (command !== "migrate" && command !== "seed") throw new Error("usage: prod.ts migrate|seed");
  if (!existsSync(PRODUCTION_ENV_FILE)) {
    throw new Error(`${PRODUCTION_ENV_FILE} not found: create it (ignored by git) with the production variables of .env.example`);
  }
  const problems = productionEnvProblems(command as ProductionCommand, process.env, knownPasswords());
  if (problems.length > 0) throw new Error(`${PRODUCTION_ENV_FILE}:\n  ${problems.join("\n  ")}`);

  if (command === "migrate") {
    const database = createDatabase({ url: process.env.TURSO_DATABASE_URL!, authToken: process.env.TURSO_AUTH_TOKEN });
    try {
      await migrate(database.db, { migrationsFolder: "drizzle" });
      const journal = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")) as { entries: { tag: string }[] };
      console.log(`production database migrated: ${journal.entries.length} migrations, latest ${journal.entries.at(-1)?.tag}`);
    } finally {
      database.client.close();
    }
    return;
  }
  await seedFromEnv(process.env);
}

/** Development (.env, .env.local) and e2e passwords, read without loading them into the environment. */
function knownPasswords(): Set<string> {
  const known = new Set<string>([E2E_USERS.admin.password, E2E_USERS.cashier.password]);
  for (const file of [".env", ".env.local"]) {
    if (!existsSync(file)) continue;
    const values = parse(readFileSync(file));
    for (const name of ["SEED_ADMIN_PASSWORD", "SEED_CASHIER_PASSWORD"]) if (values[name]) known.add(values[name]);
  }
  return known;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
