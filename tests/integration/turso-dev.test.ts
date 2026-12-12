import { afterAll } from "vitest";
import { defineRemoteProbes } from "./helpers/remote-probes";
import { findTursoBinary, startTursoDev, type TursoDev } from "./helpers/turso-dev";

// D-027: the retry and COMMIT-ambiguity rules over the HTTP transport, against
// a local `turso dev` (sqld, no account). Skips when the CLI is not installed,
// which is the case in CI.

const binary = findTursoBinary();
let dev: TursoDev | null = null;

afterAll(async () => {
  await dev?.stop();
});

defineRemoteProbes(
  `withWriteRetry and UnitOfWork over HTTP, local turso dev (${binary ? "found" : "not installed: skipped"})`,
  async () => {
    if (!binary) return null;
    dev = await startTursoDev(binary);
    return { url: dev.url };
  },
  { slowTimeout: true },
);
