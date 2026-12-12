import { existsSync } from "node:fs";
import { defineRemoteProbes } from "../integration/helpers/remote-probes";

// D-027 over the real network, against the larosinelda-dev Turso database.
// Run only with `pnpm test:turso-dev`, which loads .env.turso-dev (never in CI,
// never printed). It touches nothing but a throwaway `_probe_<random>` table
// that it creates and drops: no migrations, no seed. Without the file, skipped.

const ENV_FILE = ".env.turso-dev";

defineRemoteProbes(`withWriteRetry and UnitOfWork over the network, Turso larosinelda-dev (${existsSync(ENV_FILE) ? "configured" : "no .env.turso-dev: skipped"})`, async () => {
  if (!existsSync(ENV_FILE)) return null;
  const url = process.env.TURSO_DATABASE_URL;
  // Only a remote database: a file: URL here would mean the env file is not the one we expect.
  if (!url || !/^(libsql|https):\/\//.test(url)) return null;
  return { url, authToken: process.env.TURSO_AUTH_TOKEN };
});
