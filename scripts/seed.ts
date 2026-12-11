import "dotenv/config";
import { runSeed, seedConfigFromEnv } from "@/db/seed";
import { ScryptPasswordHasher } from "@/modules/auth/infrastructure/scrypt-password-hasher";
import { createDatabase } from "@/shared/db/client";

/**
 * `pnpm seed`: demo users and initial settings, from TURSO_DATABASE_URL and
 * SEED_* in `.env`. Safe to run again. Do not run it while `pnpm dev` is open
 * on the same local file (D-019).
 */
async function main(): Promise<void> {
  const url = process.env.TURSO_DATABASE_URL;
  if (!url) throw new Error("TURSO_DATABASE_URL is not set");
  const config = seedConfigFromEnv(process.env);
  const database = createDatabase({ url, authToken: process.env.TURSO_AUTH_TOKEN });
  try {
    const result = await runSeed(database, config, new ScryptPasswordHasher());
    // Never print passwords: only what was created.
    console.log(`users created: ${result.usersCreated.length ? result.usersCreated.join(", ") : "none (already present)"}`);
    console.log(`settings: ${result.settingsCreated ? "created (IVA 15 %)" : "already present"}`);
    console.log(`invoice sequence: ${result.invoiceSequenceCreated ? "created" : "already present"}`);
  } finally {
    database.client.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
