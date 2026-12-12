import { randomBytes } from "node:crypto";
import { createClient, type Client } from "@libsql/client";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as schema from "@/db/schema";
import type { Db, Tx } from "@/shared/db/client";
import { expectOneRow, LeaseLostError, UnexpectedRowCountError } from "@/shared/db/guards";
import { CommitAmbiguousError } from "@/shared/db/retry";
import { UnitOfWork } from "@/shared/db/uow";
import { ConflictError } from "@/shared/errors";

/** How to reach the remote libSQL server under test. */
export type RemoteTarget = { url: string; authToken?: string };

/** Decides what happens to one HTTP request: pass it, fail it before sending, or send it and lose the answer. */
type FaultRule = (body: string) => "pass" | "fail-before" | "fail-after";

/**
 * A fetch that applies `rule` to each request of the libSQL HTTP protocol,
 * to inject network failures at exact points (before BEGIN, after COMMIT…).
 */
function faultyFetch(rule: { current: FaultRule }): typeof fetch {
  return async (input, init) => {
    const request = new Request(input as RequestInfo, init);
    const body = await request.clone().text();
    const action = rule.current(body);
    if (action === "fail-before") throw new TypeError("fetch failed");
    const response = await fetch(request);
    if (action === "fail-after") {
      await response.arrayBuffer(); // the server did the work; only the answer is lost
      throw new TypeError("fetch failed");
    }
    return response;
  };
}

/** Fails the first request whose body matches `pattern`, `mode` deciding whether it reaches the server. */
function failOnce(pattern: RegExp, mode: "fail-before" | "fail-after"): FaultRule {
  let done = false;
  return (body) => {
    if (done || !pattern.test(body)) return "pass";
    done = true;
    return mode;
  };
}

const BEGIN = /"sql":"BEGIN IMMEDIATE"/;
const COMMIT = /"sql":"COMMIT"/;
const noWait = async () => {};

/**
 * The retry and COMMIT-ambiguity probes of D-027 over the HTTP transport,
 * on a throwaway `_probe_<random>` table created here and dropped afterwards
 * (nothing else in the database is touched). `connect` returns the target or
 * null to skip (missing binary or credentials).
 */
export function defineRemoteProbes(title: string, connect: () => Promise<RemoteTarget | null>, extra?: { slowTimeout?: boolean }) {
  const state: { target: RemoteTarget | null; plain: Client | null; table: string } = { target: null, plain: null, table: "" };
  const rule = { current: (() => "pass") as FaultRule };

  /** A Drizzle database over a client whose HTTP requests go through the fault injector. */
  const faultyDb = (): Db => {
    const client = createClient({ url: state.target!.url, authToken: state.target!.authToken, fetch: faultyFetch(rule) });
    clients.push(client);
    return drizzle({ client, schema });
  };
  const clients: Client[] = [];
  const t = () => sql.raw(`"${state.table}"`);
  const count = async () => Number((await state.plain!.execute(`SELECT count(*) AS n FROM "${state.table}"`)).rows[0].n);
  const insert = (tx: Tx, id: number) => tx.run(sql`INSERT INTO ${t()} (id, note) VALUES (${id}, 'probe')`);

  describe(title, () => {
    beforeAll(async () => {
      state.target = await connect();
      if (!state.target) return;
      state.plain = createClient({ url: state.target.url, authToken: state.target.authToken });
      state.table = `_probe_${randomBytes(6).toString("hex")}`;
      await state.plain.execute(`CREATE TABLE "${state.table}" (id INTEGER PRIMARY KEY, note TEXT NOT NULL)`);
    }, 60_000);

    afterAll(async () => {
      if (state.plain) {
        await state.plain.execute(`DROP TABLE IF EXISTS "${state.table}"`);
        state.plain.close();
      }
      for (const c of clients.splice(0)) c.close();
    }, 60_000);

    const probe = (name: string, fn: () => Promise<void>, timeout = 30_000) =>
      it(name, async (ctx) => {
        if (!state.target) return ctx.skip("no remote target");
        rule.current = () => "pass";
        await state.plain!.execute(`DELETE FROM "${state.table}"`);
        await fn();
      }, timeout);

    probe("retries a lock error raised before COMMIT; the first attempt is rolled back on the server", async () => {
      let runs = 0;
      await new UnitOfWork(faultyDb()).write(async (tx) => {
        runs++;
        await insert(tx, 1);
        if (runs === 1) throw Object.assign(new Error("SQLITE_BUSY: database is locked"), { code: "SQLITE_BUSY" });
      }, { sleep: noWait });
      expect(runs).toBe(2);
      expect(await count()).toBe(1);
    });

    probe("retries a network failure before COMMIT (the BEGIN request never reached the server)", async () => {
      rule.current = failOnce(BEGIN, "fail-before");
      let runs = 0;
      await new UnitOfWork(faultyDb()).write(async (tx) => {
        runs++;
        await insert(tx, 1);
      }, { sleep: noWait });
      expect(runs).toBe(2);
      expect(await count()).toBe(1);
    });

    probe("never retries business, constraint, lease or row-count errors, and leaves nothing written", async () => {
      await state.plain!.execute(`INSERT INTO "${state.table}" (id, note) VALUES (99, 'existing')`);
      const cases: [string, (tx: Tx) => Promise<unknown>, (e: unknown) => boolean][] = [
        ["business", async (tx) => { await insert(tx, 1); throw new ConflictError("PRICE_CHANGED", "x"); }, (e) => e instanceof ConflictError],
        ["constraint", async (tx) => { await insert(tx, 1); await insert(tx, 99); }, (e) => /UNIQUE|PRIMARY KEY|constraint/i.test(String(e) + String((e as { cause?: unknown }).cause))],
        ["lease", async (tx) => { await insert(tx, 1); throw new LeaseLostError(7); }, (e) => e instanceof LeaseLostError],
        ["rowsAffected", async (tx) => { await insert(tx, 1); expectOneRow(await tx.run(sql`UPDATE ${t()} SET note = 'x' WHERE id = -1`), "probe"); }, (e) => e instanceof UnexpectedRowCountError],
      ];
      for (const [name, body, matches] of cases) {
        let runs = 0;
        const error = await new UnitOfWork(faultyDb()).write(async (tx) => {
          runs++;
          return body(tx);
        }, { sleep: noWait }).catch((e: unknown) => e);
        expect(matches(error), name).toBe(true);
        expect(runs, name).toBe(1);
      }
      expect(await count()).toBe(1); // only the pre-existing row
    });

    probe("ambiguous COMMIT that did commit: verification finds the write and the body never runs again", async () => {
      rule.current = failOnce(COMMIT, "fail-after");
      let runs = 0;
      const result = await new UnitOfWork(faultyDb()).write(async (tx) => {
        runs++;
        await insert(tx, 1);
        return "first run";
      }, { sleep: noWait, verifyCommitted: async () => ((await count()) === 1 ? "found by verification" : undefined) });
      expect(result).toBe("found by verification");
      expect(runs).toBe(1);
      expect(await count()).toBe(1);
    });

    probe("ambiguous COMMIT that never arrived: verification finds nothing and it fails without a blind retry", async () => {
      rule.current = failOnce(COMMIT, "fail-before");
      let runs = 0;
      let verified = 0;
      const error = await new UnitOfWork(faultyDb()).write(async (tx) => {
        runs++;
        await insert(tx, 1);
        return "first run";
      }, { sleep: noWait, verifyCommitted: async () => { verified++; return (await count()) === 1 ? "found" : undefined; } }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(CommitAmbiguousError);
      expect(runs).toBe(1);
      expect(verified).toBe(1);
      expect(await count()).toBe(0);
    }, 30_000);

    if (extra?.slowTimeout) {
      probe("a slow transaction alone commits; with another writer waiting, sqld cuts it after ~5 s and its COMMIT is ambiguous", async () => {
        const slowAlone = await new UnitOfWork(faultyDb()).write(async (tx) => {
          await insert(tx, 1);
          await new Promise((r) => setTimeout(r, 6_000));
          return "committed";
        });
        expect(slowAlone).toBe("committed");
        await state.plain!.execute(`DELETE FROM "${state.table}"`);

        let runs = 0;
        const holder = new UnitOfWork(faultyDb()).write(async (tx) => {
          runs++;
          await insert(tx, 1);
          await new Promise((r) => setTimeout(r, 6_000));
        }, { sleep: noWait }).catch((e: unknown) => e);
        await new Promise((r) => setTimeout(r, 300));
        const waiter = await new UnitOfWork(faultyDb()).write(async (tx) => {
          await insert(tx, 2);
          return "waiter committed";
        });
        const error = await holder;
        expect(waiter).toBe("waiter committed");
        expect(error).toBeInstanceOf(CommitAmbiguousError);
        expect(String((error as Error).cause)).toMatch(/TRANSACTION_TIMEOUT|timed out/i);
        expect(runs).toBe(1); // ambiguous: never retried blindly
        expect(Number((await state.plain!.execute(`SELECT count(*) AS n FROM "${state.table}" WHERE id = 1`)).rows[0].n)).toBe(0);
        expect(await count()).toBe(1);
      }, 40_000);
    }
  });
}
