import { fileSeedAssets, runSeed, seedConfigFromEnv } from "@/db/seed";
import { ScryptPasswordHasher } from "@/modules/auth/infrastructure/scrypt-password-hasher";
import { createDatabase } from "@/shared/db/client";
import { createImageStorage } from "@/shared/images/config";

type Env = Record<string, string | undefined>;

/**
 * Runs the idempotent seed against `env` and prints what it created, never a
 * password. Loads no .env file itself: `pnpm seed` and `pnpm seed:prod` each
 * decide which file feeds `env`.
 */
export async function seedFromEnv(env: Env): Promise<void> {
  const url = env.TURSO_DATABASE_URL;
  if (!url) throw new Error("TURSO_DATABASE_URL is not set");
  const config = seedConfigFromEnv(env);
  const images = createImageStorage(env);
  // A remote database is shared (Turso): its image URLs must point to Blob, never to this machine.
  if (!url.startsWith("file:") && images.kind !== "vercel-blob") {
    throw new Error("Seeding a remote database needs BLOB_READ_WRITE_TOKEN (images go to Vercel Blob, R6)");
  }
  const database = createDatabase({ url, authToken: env.TURSO_AUTH_TOKEN });
  try {
    const result = await runSeed(database, config, new ScryptPasswordHasher(), {
      images,
      assets: fileSeedAssets("assets/images"),
    });
    console.log(`users created: ${result.usersCreated.length ? result.usersCreated.join(", ") : "none (already present)"}`);
    console.log(`settings: ${result.settingsCreated ? "created (IVA 15 %)" : "already present"}`);
    console.log(`shop info: ${result.shopInfoCreated ? "created" : "already present"}`);
    console.log(`invoice sequence: ${result.invoiceSequenceCreated ? "created" : "already present"}`);
    console.log(
      `catalogue: ${result.categoriesCreated} categories and ${result.productsCreated} products created, ` +
        `${result.imagesUploaded} pictures uploaded (${images.kind})`,
    );
    console.log(
      `inventory: ${result.suppliesCreated} supplies created (${result.initialMovements} INITIAL movements), ` +
        `${result.recipesCreated} recipes created`,
    );
  } finally {
    database.client.close();
  }
}
