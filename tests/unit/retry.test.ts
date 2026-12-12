import { LibsqlError } from "@libsql/client";
import { DrizzleQueryError } from "drizzle-orm/errors";
import { describe, expect, it, vi } from "vitest";
import {
  LocalDatabaseRestartRequiredError,
  WriteLockReentryError,
  WriteLockTimeoutError,
} from "@/shared/db/local-write-guard";
import { CommitAmbiguousError, isRetryableWriteError, withWriteRetry } from "@/shared/db/retry";
import { UnitOfWork } from "@/shared/db/uow";
import { ConflictError } from "@/shared/errors";

/** Wraps a driver error the way Drizzle 0.45 does for failed queries. */
const wrapped = (cause: unknown) => new DrizzleQueryError("UPDATE x", [], cause as Error);
const libsql = (code: string, message = code) => new LibsqlError(message, code);
const noSleep = async () => {};

describe("isRetryableWriteError", () => {
  it.each([
    ["SQLITE_BUSY", libsql("SQLITE_BUSY")],
    ["SQLITE_LOCKED", libsql("SQLITE_LOCKED")],
    ["wrapped SQLITE_BUSY", wrapped(libsql("SQLITE_BUSY"))],
    ["'database is locked' text", new Error("SQLITE_BUSY: database is locked")],
    ["websocket drop", libsql("HRANA_WEBSOCKET_ERROR")],
    ["stream closed", wrapped(libsql("HRANA_CLOSED_ERROR"))],
    ["socket reset", Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" })],
    ["fetch failed", new TypeError("fetch failed")],
  ])("retries %s", (_label, error) => {
    expect(isRetryableWriteError(error)).toBe(true);
  });

  it.each([
    ["constraint", wrapped(libsql("SQLITE_CONSTRAINT", "CHECK constraint failed: x"))],
    ["business error", new ConflictError("INSUFFICIENT_STOCK", "sin stock")],
    ["ambiguous commit", new CommitAmbiguousError(libsql("HRANA_WEBSOCKET_ERROR"))],
    ["rowsAffected / lease", new Error("LeaseLostError: expected 1 row")],
    // D-019: a BUSY on a local client is never retried on it, even though its cause is SQLITE_BUSY.
    ["local client needing restart", wrapped(new LocalDatabaseRestartRequiredError("/db/x.db", libsql("SQLITE_BUSY")))],
    ["nested write", wrapped(new WriteLockReentryError("/db/x.db"))],
    ["write-lock timeout", new WriteLockTimeoutError("/db/x.db", 100)],
    ["unknown", new Error("boom")],
    ["non-error", "oops"],
  ])("does not retry %s", (_label, error) => {
    expect(isRetryableWriteError(error)).toBe(false);
  });
});

describe("withWriteRetry", () => {
  it("retries transient failures and returns the eventual result", async () => {
    const fn = vi.fn()
      .mockRejectedValueOnce(libsql("SQLITE_BUSY"))
      .mockRejectedValueOnce(libsql("HRANA_WEBSOCKET_ERROR"))
      .mockResolvedValueOnce("done");
    const waits: number[] = [];
    await expect(withWriteRetry(fn, { sleep: async (ms) => void waits.push(ms), jitterMs: 0 })).resolves.toBe("done");
    expect(fn).toHaveBeenCalledTimes(3);
    expect(waits).toEqual([50, 150]);
  });

  it("gives up after 3 attempts with the last error", async () => {
    const busy = libsql("SQLITE_BUSY");
    const fn = vi.fn().mockRejectedValue(busy);
    await expect(withWriteRetry(fn, { sleep: noSleep })).rejects.toBe(busy);
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("adds bounded jitter to the backoff", async () => {
    const waits: number[] = [];
    const fn = vi.fn().mockRejectedValueOnce(libsql("SQLITE_BUSY")).mockResolvedValueOnce(1);
    await withWriteRetry(fn, { sleep: async (ms) => void waits.push(ms), jitterMs: 25 });
    expect(waits[0]).toBeGreaterThanOrEqual(50);
    expect(waits[0]).toBeLessThanOrEqual(75);
  });

  it("never retries business or constraint errors", async () => {
    for (const error of [new ConflictError("PRICE_CHANGED", "x"), wrapped(libsql("SQLITE_CONSTRAINT"))]) {
      const fn = vi.fn().mockRejectedValue(error);
      await expect(withWriteRetry(fn, { sleep: noSleep })).rejects.toBe(error);
      expect(fn).toHaveBeenCalledTimes(1);
    }
  });

  it("on an ambiguous COMMIT verifies instead of retrying", async () => {
    const fn = vi.fn().mockRejectedValue(new CommitAmbiguousError(libsql("HRANA_WEBSOCKET_ERROR")));
    const verifyCommitted = vi.fn().mockResolvedValue({ saleId: 7 });
    await expect(withWriteRetry(fn, { sleep: noSleep, verifyCommitted })).resolves.toEqual({ saleId: 7 });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(verifyCommitted).toHaveBeenCalledTimes(1);
  });

  it("an ambiguous COMMIT that cannot be confirmed is surfaced, not retried", async () => {
    const ambiguous = new CommitAmbiguousError(libsql("HRANA_WEBSOCKET_ERROR"));
    const fn = vi.fn().mockRejectedValue(ambiguous);
    await expect(withWriteRetry(fn, { sleep: noSleep, verifyCommitted: async () => undefined })).rejects.toBe(ambiguous);
    await expect(withWriteRetry(fn, { sleep: noSleep })).rejects.toBe(ambiguous);
    expect(fn).toHaveBeenCalledTimes(2);
  });
});

describe("UnitOfWork COMMIT ambiguity", () => {
  /** Fake database whose transaction runs the body and then fails as a COMMIT would. */
  const failingCommit = (error: unknown) => ({
    transaction: async <T>(body: (tx: never) => Promise<T>) => {
      await body({} as never);
      throw error;
    },
  });

  it("a failure after the body completed becomes CommitAmbiguousError", async () => {
    const uow = new UnitOfWork(failingCommit(libsql("HRANA_WEBSOCKET_ERROR")) as never);
    const body = vi.fn().mockResolvedValue("x");
    await expect(uow.write(body, { sleep: noSleep })).rejects.toBeInstanceOf(CommitAmbiguousError);
    expect(body).toHaveBeenCalledTimes(1);
  });

  it("uses the verification result when the write turns out to be committed", async () => {
    const uow = new UnitOfWork(failingCommit(libsql("HRANA_WEBSOCKET_ERROR")) as never);
    await expect(uow.write(async () => "x", { sleep: noSleep, verifyCommitted: async () => "found" })).resolves.toBe("found");
  });
});
