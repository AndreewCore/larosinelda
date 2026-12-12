import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { delimiter, join } from "node:path";

/**
 * The `turso` CLI (which ships `turso dev`, a local sqld speaking the same
 * HTTP/Hrana protocol as Turso), or null if it is not installed: TURSO_BIN,
 * then PATH, then the installer's default ~/.turso. Tests that need it skip.
 */
export function findTursoBinary(): string | null {
  const candidates = [
    process.env.TURSO_BIN,
    ...(process.env.PATH ?? "").split(delimiter).map((dir) => join(dir, "turso")),
    join(homedir(), ".turso", "turso"),
  ];
  return candidates.find((path): path is string => !!path && existsSync(path)) ?? null;
}

/** A free TCP port on localhost. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });
}

export type TursoDev = { url: string; stop: () => Promise<void> };

/** Starts `turso dev` on a throwaway database file and waits until it answers HTTP. */
export async function startTursoDev(binary: string): Promise<TursoDev> {
  const dir = mkdtempSync(join(tmpdir(), "rosinelda-turso-dev-"));
  const port = await freePort();
  const child: ChildProcess = spawn(binary, ["dev", "--port", String(port), "--db-file", join(dir, "dev.db")], {
    stdio: "ignore",
    // turso dev runs the sqld next to it; make sure it can find it.
    env: { ...process.env, PATH: [join(homedir(), ".turso"), process.env.PATH].join(delimiter) },
  });
  const url = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 20_000;
  for (;;) {
    try {
      const res = await fetch(`${url}/health`);
      if (res.ok) break;
    } catch {
      // not listening yet
    }
    if (child.exitCode !== null) throw new Error(`turso dev exited with code ${child.exitCode}`);
    if (Date.now() > deadline) {
      child.kill("SIGKILL");
      throw new Error("turso dev did not become ready within 20 s");
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  return {
    url,
    stop: async () => {
      if (child.exitCode === null) {
        const exited = new Promise((r) => child.once("exit", r));
        child.kill("SIGTERM");
        await Promise.race([exited, new Promise((r) => setTimeout(r, 3_000))]);
        if (child.exitCode === null) child.kill("SIGKILL");
      }
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
