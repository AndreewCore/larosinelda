import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { migrate } from "drizzle-orm/libsql/migrator";
import { fileSeedAssets, runSeed, seedConfigFromEnv } from "@/db/seed";
import { ScryptPasswordHasher } from "@/modules/auth/infrastructure/scrypt-password-hasher";
import { createDatabase } from "@/shared/db/client";
import { LocalDevStorage } from "@/shared/images/adapters";

/**
 * Prepares the end-to-end database before Playwright starts the server: the
 * real migrations plus the idempotent seed, on its own file (never the
 * development one, D-019). Both steps are idempotent, so nothing is deleted.
 */
async function main(): Promise<void> {
  const url = process.env.TURSO_DATABASE_URL;
  if (!url?.startsWith("file:")) throw new Error("e2e needs a local TURSO_DATABASE_URL (file:…)");
  mkdirSync(dirname(url.slice("file:".length)), { recursive: true }); // libSQL creates the file, not its folder
  const database = createDatabase({ url });
  try {
    await migrate(database.db, { migrationsFolder: "drizzle" });
    const result = await runSeed(database, seedConfigFromEnv(process.env), new ScryptPasswordHasher(), {
      // Always local: e2e must never write to a real Blob store.
      images: new LocalDevStorage(),
      assets: fileSeedAssets("assets/images"),
    });
    // Rate-limit history of earlier runs (D-043): a repeated "wrong password" test must not lock the seeded admin.
    await database.client.execute("DELETE FROM login_attempts");
    console.log(`e2e database ready (${url}); users created: ${result.usersCreated.length}, products created: ${result.productsCreated}, supplies created: ${result.suppliesCreated}, recipes created: ${result.recipesCreated}`);
  } finally {
    database.client.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
