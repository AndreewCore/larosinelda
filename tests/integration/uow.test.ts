import { createClient } from "@libsql/client";
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { categories, products, settings, supplies } from "@/db/schema";
import type { Tx } from "@/shared/db/client";
import { UnitOfWork } from "@/shared/db/uow";
import { ConflictError } from "@/shared/errors";
import { createTestDatabase, type TestDatabase } from "./helpers/test-db";

let t: TestDatabase;
let uow: UnitOfWork;

beforeEach(async () => {
  t = await createTestDatabase();
  uow = new UnitOfWork(t.db);
  await t.db.insert(settings).values({ id: 1 });
});
afterEach(() => t.close());

/** Row counts of the tables a test writes to. */
async function counts() {
  const [c] = await t.db.select({ n: sql<number>`count(*)` }).from(categories);
  const [p] = await t.db.select({ n: sql<number>`count(*)` }).from(products);
  const [s] = await t.db.select({ n: sql<number>`count(*)` }).from(supplies);
  const [cfg] = await t.db.select().from(settings);
  return { categories: c.n, products: p.n, supplies: s.n, settingsVersion: cfg.version };
}

describe("uow.write()", () => {
  it("commits every write of the unit together", async () => {
    await uow.write(async (tx) => {
      const [cat] = await tx.insert(categories).values({ name: "Helados", slug: "helados" }).returning();
      await tx.insert(products).values({ categoryId: cat.id, name: "Cono simple", priceCents: 150 });
      await tx.update(settings).set({ version: sql`${settings.version} + 1` });
    });
    expect(await counts()).toEqual({ categories: 1, products: 1, supplies: 0, settingsVersion: 2 });
  });

  it("rolls back everything when the body fails half-way", async () => {
    const failure = new ConflictError("FORCED", "fallo forzado a mitad de la transacción");
    await expect(
      uow.write(async (tx) => {
        const [cat] = await tx.insert(categories).values({ name: "Helados", slug: "helados" }).returning();
        await tx.insert(products).values({ categoryId: cat.id, name: "Cono simple", priceCents: 150 });
        await tx.update(settings).set({ version: sql`${settings.version} + 1` });
        throw failure;
      }),
    ).rejects.toBe(failure);
    expect(await counts()).toEqual({ categories: 0, products: 0, supplies: 0, settingsVersion: 1 });
  });

  it("rolls back earlier writes when a later statement violates a constraint, without retrying", async () => {
    const body = vi.fn(async (tx: Tx) => {
      await tx.insert(supplies).values({ name: "Leche", unit: "ml", stockQty: 10 });
      await tx.update(supplies).set({ stockQty: -1 }).where(eq(supplies.name, "Leche"));
    });
    // Drizzle wraps the driver error; the constraint name is in its cause.
    await expect(uow.write(body)).rejects.toSatisfy((e: unknown) =>
      /CHECK constraint failed: supplies_stock_non_negative/.test(String((e as Error).cause)),
    );
    expect(body).toHaveBeenCalledTimes(1);
    expect((await counts()).supplies).toBe(0);
  });

  it("takes the write lock at BEGIN (IMMEDIATE), before the first statement", async () => {
    // A second connection with no busy timeout fails fast if the lock is held.
    const other = createClient({ url: t.url, timeout: 0 });
    try {
      await uow.write(async (tx) => {
        await tx.select().from(settings); // read only: a DEFERRED transaction would hold no write lock yet
        await expect(other.execute("UPDATE settings SET version = version + 1")).rejects.toMatchObject({
          code: "SQLITE_BUSY",
        });
      });
    } finally {
      other.close();
    }
  });
});
