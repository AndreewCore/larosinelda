import { fileSeedAssets, runSeed, seedConfigFromEnv, type SeedResult } from "@/db/seed";
import { ScryptPasswordHasher } from "@/modules/auth/infrastructure/scrypt-password-hasher";
import { createDatabase } from "@/shared/db/client";
import { createImageStorage } from "@/shared/images/config";

type Env = Record<string, string | undefined>;

/**
 * Lines about the public site's data (D-031, D-035, D-037): whether the
 * shop_info row was created, filled or got the new hero, and how many
 * descriptions, demo promotions and product illustrations (D-038) the run
 * added. Every field is printed,
 * so a run against production shows what it changed even when it is "nothing".
 */
export function seedSiteReport(result: SeedResult): string[] {
  return [
    `shop info: ${result.shopInfoCreated ? "created" : "already present"}`,
    `shopInfoFilled: ${result.shopInfoFilled ? "yes (empty public fields or the video filled)" : "no"}`,
    `heroImageReplaced: ${result.heroImageReplaced ? "yes (pre-redesign hero swapped)" : "no"}`,
    `descriptionsFilled: ${result.descriptionsFilled}`,
    `promotionsCreated: ${result.promotionsCreated}`,
    `imagesFilled: ${result.imagesFilled}`,
    `photosSharpened: ${result.photosSharpened}`,
    `basketUpgraded: ${result.basketUpgraded ? "yes (three scoops, version bumped)" : "no"}`,
  ];
}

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
    for (const line of seedSiteReport(result)) console.log(line);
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
