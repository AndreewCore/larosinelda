import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

export type ExternalLock = { done: Promise<void>; child: ChildProcess };

/**
 * Opens a transaction on `url` from a separate Node process and keeps it open
 * for `holdMs`, like another serverless instance or a second session would.
 * "write" holds the write lock (BEGIN IMMEDIATE + UPDATE, then COMMIT); "read"
 * holds a read snapshot (BEGIN READONLY + SELECT, then ROLLBACK). A separate
 * process is required because the local driver is synchronous: an in-process
 * holder could never release while this process waits in SQLite's busy
 * handler. Resolves once the lock is held.
 */
export async function holdLockInChildProcess(url: string, holdMs: number, mode: "write" | "read" = "write"): Promise<ExternalLock> {
  const body =
    mode === "write"
      ? `await tx.execute("UPDATE settings SET version = version + 1");`
      : `await tx.execute("SELECT count(*) FROM settings");`;
  const end = mode === "write" ? "tx.commit()" : "tx.rollback()";
  const script = `
    import { createClient } from "@libsql/client";
    const c = createClient({ url: ${JSON.stringify(url)} });
    const tx = await c.transaction(${JSON.stringify(mode)});
    ${body}
    console.log("LOCKED");
    setTimeout(async () => { await ${end}; c.close(); }, ${holdMs});
  `;
  const child = spawn(process.execPath, ["--input-type=module", "-e", script], { cwd: ROOT, stdio: ["ignore", "pipe", "inherit"] });
  const done = new Promise<void>((resolve, reject) => {
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`external ${mode}r exited with ${code}`))));
  });
  await new Promise<void>((resolve, reject) => {
    child.stdout!.on("data", (chunk: Buffer) => chunk.toString().includes("LOCKED") && resolve());
    child.on("error", reject);
    child.on("exit", (code) => reject(new Error(`external ${mode}r exited early with ${code}`)));
  });
  return { done, child };
}

/** Holds the write lock from another process (see holdLockInChildProcess). */
export function holdWriteLockInChildProcess(url: string, holdMs: number): Promise<ExternalLock> {
  return holdLockInChildProcess(url, holdMs, "write");
}
