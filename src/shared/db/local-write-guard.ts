import { AsyncLocalStorage } from "node:async_hooks";
import { realpathSync } from "node:fs";
import { dirname, basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Client, InArgs, InStatement, Transaction, TransactionMode } from "@libsql/client";

/**
 * Process-local write serialisation for `file:` databases (D-019).
 *
 * @libsql/client 0.18.0 does not reset a statement that failed with SQLITE_BUSY
 * and hands the connection back to its pool; that connection then refuses every
 * COMMIT ("SQL statements in progress"). The local driver is also synchronous,
 * so SQLite's busy handler blocks the event loop and an in-process lock holder
 * can never release while a contender waits. One async mutex per database file
 * removes in-process contention entirely. It cannot coordinate other processes:
 * a SQLITE_BUSY caused by one marks the client as requiring a process restart.
 */

/** A local client hit SQLITE_BUSY/LOCKED and may hold a contaminated connection. */
export class LocalDatabaseRestartRequiredError extends Error {
  constructor(
    readonly databaseKey: string,
    cause: unknown,
  ) {
    super(
      `Local database ${databaseKey} hit SQLITE_BUSY/LOCKED from another process; ` +
        "this client may hold a contaminated connection (D-019). Restart the process.",
      { cause },
    );
    this.name = "LocalDatabaseRestartRequiredError";
  }
}

/** A write was started while the same async context already owns the file's write lock. */
export class WriteLockReentryError extends Error {
  constructor(databaseKey: string) {
    super(
      `Nested write on ${databaseKey} while this context already owns its write lock: ` +
        "use the transaction handle (tx) instead of the database.",
    );
    this.name = "WriteLockReentryError";
  }
}

/** The write lock was not granted in time: a leaked transaction or an unscoped nested write. */
export class WriteLockTimeoutError extends Error {
  constructor(databaseKey: string, waitedMs: number) {
    super(`Timed out after ${waitedMs} ms waiting for the write lock of ${databaseKey}.`);
    this.name = "WriteLockTimeoutError";
  }
}

type Waiter = { grant: () => void };

/** FIFO async mutex. Counters are exposed so tests can prove every write went through it. */
export class AsyncMutex {
  private locked = false;
  private readonly queue: Waiter[] = [];
  /** Total grants since creation. */
  acquisitions = 0;
  /** Highest number of waiters seen at once. */
  maxQueued = 0;

  /** Waiters not yet granted. */
  get pending(): number {
    return this.queue.length;
  }

  get isLocked(): boolean {
    return this.locked;
  }

  /**
   * Resolves with an idempotent release function once the lock is granted.
   * Rejects after `timeoutMs` so a leaked lock surfaces instead of hanging.
   */
  acquire(timeoutMs: number, key: string): Promise<() => void> {
    return new Promise((resolvePromise, reject) => {
      const grant = () => {
        this.locked = true;
        this.acquisitions++;
        let released = false;
        resolvePromise(() => {
          if (released) return;
          released = true;
          this.handOver();
        });
      };
      if (!this.locked) return grant();
      const waiter: Waiter = { grant };
      const timer = setTimeout(() => {
        const index = this.queue.indexOf(waiter);
        if (index === -1) return;
        this.queue.splice(index, 1);
        reject(new WriteLockTimeoutError(key, timeoutMs));
      }, timeoutMs);
      waiter.grant = () => {
        clearTimeout(timer);
        grant();
      };
      this.queue.push(waiter);
      this.maxQueued = Math.max(this.maxQueued, this.queue.length);
    });
  }

  /** Passes the lock to the next waiter in arrival order, or frees it. */
  private handOver(): void {
    const next = this.queue.shift();
    if (next) next.grant();
    else this.locked = false;
  }
}

// On globalThis so that every bundle or module instance in the process (Next
// compiles route handlers and server components separately) shares one registry.
const REGISTRY = Symbol.for("larosinelda.localWriteLocks");
const SCOPE = Symbol.for("larosinelda.localWriteScope");
type Globals = typeof globalThis & {
  [REGISTRY]?: Map<string, AsyncMutex>;
  [SCOPE]?: AsyncLocalStorage<WriteScope>;
};
const globals = globalThis as Globals;
const locks = (globals[REGISTRY] ??= new Map());
const scopes = (globals[SCOPE] ??= new AsyncLocalStorage<WriteScope>());

/** Files whose write lock is owned by a transaction opened in the current async context. */
type WriteScope = { owned: Set<string> };

/**
 * Canonical key of a local database file, or null for remote and in-memory
 * databases (which need no process lock). Spellings of the same file
 * (`file:data/x.db`, `file:./data/x.db`, `file:///abs/data/x.db`, symlinks)
 * map to the same key.
 */
export function localDatabaseKey(url: string): string | null {
  if (!url.startsWith("file:")) return null;
  const withoutQuery = url.split("?")[0];
  let path: string;
  if (withoutQuery.startsWith("file://")) path = fileURLToPath(withoutQuery);
  else path = decodeURIComponent(withoutQuery.slice("file:".length));
  if (path === "" || path === ":memory:") return null;
  const absolute = resolve(path);
  // The file may not exist yet; canonicalise its directory so symlinked parents still match.
  try {
    return realpathSync(absolute);
  } catch {
    try {
      return join(realpathSync(dirname(absolute)), basename(absolute));
    } catch {
      return absolute;
    }
  }
}

/** The single mutex of a database file in this process. */
export function getLocalWriteLock(key: string): AsyncMutex {
  let lock = locks.get(key);
  if (!lock) {
    lock = new AsyncMutex();
    locks.set(key, lock);
  }
  return lock;
}

/**
 * Runs `fn` in a write scope: a transaction opened inside it records that this
 * context owns the file's lock, so a nested write through the database instead
 * of `tx` fails fast with WriteLockReentryError instead of deadlocking.
 */
export function runInWriteScope<T>(fn: () => Promise<T>): Promise<T> {
  // A nested scope inherits what its parent already owns (a copy, so sibling
  // scopes never see each other's transactions).
  return scopes.run({ owned: new Set(scopes.getStore()?.owned) }, fn);
}

/** SELECT/EXPLAIN cannot write in SQLite; anything else is treated as a write. */
function isReadOnlySql(sql: string): boolean {
  const code = sql.replace(/^(\s+|--[^\n]*\n?|\/\*[\s\S]*?\*\/)+/, "");
  return /^(select|explain)\b/i.test(code);
}

function sqlOf(stmt: InStatement | [string, InArgs?] | string): string {
  if (typeof stmt === "string") return stmt;
  if (Array.isArray(stmt)) return stmt[0];
  return stmt.sql;
}

/** True for SQLITE_BUSY/LOCKED anywhere in the error's cause chain. */
function isLockContention(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 6 && current; depth++) {
    const { code, extendedCode } = current as { code?: unknown; extendedCode?: unknown };
    if (typeof code === "string" && /^SQLITE_(BUSY|LOCKED)/.test(code)) return true;
    if (typeof extendedCode === "string" && /^SQLITE_(BUSY|LOCKED)/.test(extendedCode)) return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

export type LocalWriteGuardOptions = {
  /** Longest wait for the write lock before WriteLockTimeoutError (default 30 s). */
  lockTimeoutMs?: number;
  /** One-time setup run under the lock before the first operation (journal mode, D-026). */
  init?: (client: Client) => Promise<unknown>;
};

/** State of a guarded local client, for health checks and tests. */
export type LocalWriteGuard = {
  key: string;
  lock: AsyncMutex;
  /** Set after a SQLITE_BUSY/LOCKED: every later operation is refused. */
  readonly restartRequired: LocalDatabaseRestartRequiredError | null;
};

/**
 * Wraps a local `file:` client so that every write (execute, batch, migrate,
 * executeMultiple, every transaction) holds the file's process-wide mutex and
 * any lock contention poisons the client instead of being retried on it.
 */
export function guardLocalClient(
  client: Client,
  key: string,
  { lockTimeoutMs = 30_000, init }: LocalWriteGuardOptions = {},
): { client: Client; guard: LocalWriteGuard } {
  const lock = getLocalWriteLock(key);
  let restartRequired: LocalDatabaseRestartRequiredError | null = null;

  const checkUsable = () => {
    if (restartRequired) throw restartRequired;
  };

  // `init` (e.g. switching the file to WAL, D-026) runs once, under the
  // mutex, before the first operation of this client; a failure is retried on
  // the next operation instead of being cached. Inside a write scope that
  // already holds this file's lock it is postponed: waiting for the lock there
  // would deadlock, and the journal mode is a property of the file that
  // another client has normally set already.
  let ready: Promise<void> | null = init ? null : Promise.resolve();
  const ensureReady = (): Promise<void> => {
    if (ready === null && ownedHere()) return Promise.resolve();
    ready ??= (async () => {
      const release = await lock.acquire(lockTimeoutMs, key);
      try {
        await init!(client);
      } finally {
        release();
      }
    })().catch((error: unknown) => {
      ready = null;
      throw error;
    });
    return ready;
  };

  /** Converts lock contention into the sticky restart-required state. */
  const intercept = (error: unknown): never => {
    if (isLockContention(error)) {
      if (!restartRequired) {
        restartRequired = new LocalDatabaseRestartRequiredError(key, error);
        console.error(restartRequired.message);
      }
      throw restartRequired;
    }
    throw error;
  };

  const ownedHere = () => scopes.getStore()?.owned.has(key) ?? false;

  /** Runs one autocommit write under the mutex. */
  const exclusive = async <T>(run: () => Promise<T>): Promise<T> => {
    await ensureReady();
    checkUsable();
    if (ownedHere()) throw new WriteLockReentryError(key);
    const release = await lock.acquire(lockTimeoutMs, key);
    try {
      checkUsable();
      return await run().catch(intercept);
    } finally {
      release();
    }
  };

  /** Read paths only check the client is still usable. */
  const read = async <T>(run: () => Promise<T>): Promise<T> => {
    await ensureReady();
    checkUsable();
    return run().catch(intercept);
  };

  const openTransaction = async (mode: TransactionMode | undefined): Promise<Transaction> => {
    await ensureReady();
    checkUsable();
    // Read transactions too: a SHARED lock held across awaits would make an
    // in-process COMMIT wait in the blocking busy handler (rollback-journal mode).
    if (ownedHere()) throw new WriteLockReentryError(key);
    const release = await lock.acquire(lockTimeoutMs, key);
    const scope = scopes.getStore();
    try {
      checkUsable();
      const tx = await client.transaction(mode).catch(intercept);
      scope?.owned.add(key);
      return wrapTransaction(tx, () => {
        scope?.owned.delete(key);
        release();
      });
    } catch (error) {
      release();
      throw error;
    }
  };

  /** Releases the lock once the transaction ends, whatever the outcome. */
  const wrapTransaction = (tx: Transaction, end: () => void): Transaction => {
    let ended = false;
    const finish = () => {
      if (ended) return;
      ended = true;
      end();
    };
    return {
      execute: (stmt: InStatement) => tx.execute(stmt).catch(intercept),
      batch: (stmts: InStatement[]) => tx.batch(stmts).catch(intercept),
      executeMultiple: (sql: string) => tx.executeMultiple(sql).catch(intercept),
      // libsql returns the connection to the pool on commit/rollback/close even
      // when the statement fails, so the lock is released on every exit path.
      commit: () => tx.commit().catch(intercept).finally(finish),
      rollback: () => tx.rollback().catch(intercept).finally(finish),
      close: () => {
        try {
          tx.close();
        } finally {
          finish();
        }
      },
      get closed() {
        return tx.closed;
      },
    } as Transaction;
  };

  const guarded = {
    execute(stmtOrSql: InStatement | string, args?: InArgs) {
      const stmt: InStatement = typeof stmtOrSql === "string" ? { sql: stmtOrSql, args: args ?? [] } : stmtOrSql;
      const run = () => client.execute(stmt);
      return isReadOnlySql(sqlOf(stmt)) ? read(run) : exclusive(run);
    },
    batch(stmts: Array<InStatement | [string, InArgs?]>, mode?: TransactionMode) {
      const run = () => client.batch(stmts, mode);
      return mode === "read" ? read(run) : exclusive(run);
    },
    migrate: (stmts: InStatement[]) => exclusive(() => client.migrate(stmts)),
    executeMultiple: (sql: string) => exclusive(() => client.executeMultiple(sql)),
    transaction: (mode?: TransactionMode) => openTransaction(mode),
    sync: () => client.sync(),
    close: () => client.close(),
    // reconnect() would close connections under transactions still in flight; D-019 forbids it.
    reconnect: () => {
      throw new Error("reconnect() is disabled on local databases (D-019): restart the process instead.");
    },
    get closed() {
      return client.closed;
    },
    get protocol() {
      return client.protocol;
    },
  } as Client;

  return {
    client: guarded,
    guard: {
      key,
      lock,
      get restartRequired() {
        return restartRequired;
      },
    },
  };
}
