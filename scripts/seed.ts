import "dotenv/config";
import { seedFromEnv } from "./lib/run-seed";

/**
 * `pnpm seed`: demo users, initial settings, the shop's public information, the catalogue with its
 * pictures and the demo supplies and recipes, from TURSO_DATABASE_URL, SEED_* and BLOB_READ_WRITE_TOKEN in
 * `.env`. Safe to run again. Do not run it while `pnpm dev` is open on the
 * same local file (D-019). Production uses `pnpm seed:prod` (scripts/prod.ts).
 */
seedFromEnv(process.env).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
