import type { Db, Tx } from "@/shared/db/client";
import { runInWriteScope } from "@/shared/db/local-write-guard";
import { CommitAmbiguousError, withWriteRetry, type RetryOptions } from "@/shared/db/retry";

/**
 * Unit of Work for multi-table writes. Every call is one `BEGIN IMMEDIATE …
 * COMMIT/ROLLBACK`: drizzle-orm 0.45.4 calls `client.transaction()` without
 * arguments and @libsql/client 0.18 defaults that to mode "write" (D-008).
 * On a local file the guarded client also serialises it with every other
 * write of the process (D-019).
 */
export class UnitOfWork {
  constructor(private readonly db: Pick<Db, "transaction">) {}

  /**
   * Runs `fn` in a write transaction, rolling back everything if it throws.
   * Transient pre-COMMIT failures are retried (`withWriteRetry`), so `fn` must
   * only touch the database through `tx`. A failure after `fn` returned is a
   * COMMIT failure and surfaces as `CommitAmbiguousError`. Inside `fn`, a
   * write through the database instead of `tx` fails with WriteLockReentryError.
   */
  write<T>(fn: (tx: Tx) => Promise<T>, options?: RetryOptions<T>): Promise<T> {
    return runInWriteScope(() => withWriteRetry(() => this.runOnce(fn), options));
  }

  /** One transaction attempt; tells body failures apart from COMMIT failures. */
  private async runOnce<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    let bodyCompleted = false;
    try {
      return await this.db.transaction(async (tx) => {
        const result = await fn(tx as Tx);
        bodyCompleted = true;
        return result;
      });
    } catch (error) {
      if (bodyCompleted) throw new CommitAmbiguousError(error);
      throw error;
    }
  }
}
