import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/**
 * Holds the database write lock from a separate Node process for `holdMs`,
 * like another serverless instance would. Needed because the local libSQL
 * driver is synchronous: an in-process holder can never release the lock while
 * this process is blocked in SQLite's busy handler. Resolves once the lock is held.
 */
export async function holdWriteLockInChildProcess(url: string, holdMs: number): Promise<{ done: Promise<void>; child: ChildProcess }> {
  const script = `
    import { createClient } from "@libsql/client";
    const c = createClient({ url: ${JSON.stringify(url)} });
    const tx = await c.transaction("write");
    await tx.execute("UPDATE settings SET version = version + 1");
    console.log("LOCKED");
    setTimeout(async () => { await tx.commit(); c.close(); }, ${holdMs});
  `;
  const child = spawn(process.execPath, ["--input-type=module", "-e", script], { cwd: ROOT, stdio: ["ignore", "pipe", "inherit"] });
  const done = new Promise<void>((resolve, reject) => {
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`external writer exited with ${code}`))));
  });
  await new Promise<void>((resolve, reject) => {
    child.stdout!.on("data", (chunk: Buffer) => chunk.toString().includes("LOCKED") && resolve());
    child.on("error", reject);
    child.on("exit", (code) => reject(new Error(`external writer exited early with ${code}`)));
  });
  return { done, child };
}
