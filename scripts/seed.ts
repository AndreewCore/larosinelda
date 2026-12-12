import "dotenv/config";
import { fileSeedAssets, runSeed, seedConfigFromEnv } from "@/db/seed";
import { ScryptPasswordHasher } from "@/modules/auth/infrastructure/scrypt-password-hasher";
import { createDatabase } from "@/shared/db/client";
import { createImageStorage } from "@/shared/images/config";

/**
 * `pnpm seed`: demo users, initial settings, the shop's public information, the catalogue with its
 * pictures and the demo supplies and recipes, from TURSO_DATABASE_URL, SEED_* and BLOB_READ_WRITE_TOKEN in
 * `.env`. Safe to run again. Do not run it while `pnpm dev` is open on the
 * same local file (D-019).
 */
async function main(): Promise<void> {
  const url = process.env.TURSO_DATABASE_URL;
  if (!url) throw new Error("TURSO_DATABASE_URL is not set");
  const config = seedConfigFromEnv(process.env);
  const images = createImageStorage(process.env);
  // A remote database is shared (Turso): its image URLs must point to Blob, never to this machine.
  if (!url.startsWith("file:") && images.kind !== "vercel-blob") {
    throw new Error("Seeding a remote database needs BLOB_READ_WRITE_TOKEN (images go to Vercel Blob, R6)");
  }
  const database = createDatabase({ url, authToken: process.env.TURSO_AUTH_TOKEN });
  try {
    const result = await runSeed(database, config, new ScryptPasswordHasher(), {
      images,
      assets: fileSeedAssets("assets/images"),
    });
    // Never print passwords: only what was created.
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

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
