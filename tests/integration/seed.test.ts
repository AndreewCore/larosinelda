import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { invoiceSequence, settings, users } from "@/db/schema";
import { runSeed, seedConfigFromEnv, type SeedConfig } from "@/db/seed";
import { ScryptPasswordHasher } from "@/modules/auth/infrastructure/scrypt-password-hasher";
import { createTestDatabase, type TestDatabase } from "./helpers/test-db";

const hasher = new ScryptPasswordHasher({ N: 2 ** 10, r: 8, p: 1, keyLength: 32, saltLength: 16 });
const config: SeedConfig = seedConfigFromEnv({
  SEED_ADMIN_EMAIL: " Admin@Rosinelda.TEST ",
  SEED_ADMIN_PASSWORD: "admin-demo-123",
  SEED_CASHIER_EMAIL: "cajero@rosinelda.test",
  SEED_CASHIER_PASSWORD: "cajero-demo-123",
});

let t: TestDatabase;
beforeEach(async () => (t = await createTestDatabase()));
afterEach(() => t.close());

describe("seed", () => {
  it("creates the demo admin and cashier, settings with IVA 15 % and the invoice sequence", async () => {
    const result = await runSeed(t, config, hasher);
    expect(result).toEqual({
      usersCreated: ["admin@rosinelda.test", "cajero@rosinelda.test"],
      settingsCreated: true,
      invoiceSequenceCreated: true,
    });
    const rows = await t.db.select().from(users);
    expect(rows.map((u) => [u.email, u.role, u.active])).toEqual([
      ["admin@rosinelda.test", "ADMIN", true],
      ["cajero@rosinelda.test", "CASHIER", true],
    ]);
    for (const u of rows) expect(u.passwordHash).toMatch(/^scrypt\$/);
    expect(await hasher.verify("admin-demo-123", rows[0].passwordHash)).toBe(true);
    expect(await t.db.select().from(settings)).toMatchObject([{ id: 1, ivaRateBp: 1500, version: 1 }]);
    expect(await t.db.select().from(invoiceSequence)).toMatchObject([{ id: 1, lastValue: 0 }]);
  });

  it("running it twice duplicates nothing and changes nothing", async () => {
    await runSeed(t, config, hasher);
    const before = {
      users: await t.db.select().from(users),
      settings: await t.db.select().from(settings),
      sequence: await t.db.select().from(invoiceSequence),
    };
    const second = await runSeed(t, config, hasher);
    expect(second).toEqual({ usersCreated: [], settingsCreated: false, invoiceSequenceCreated: false });
    expect({
      users: await t.db.select().from(users),
      settings: await t.db.select().from(settings),
      sequence: await t.db.select().from(invoiceSequence),
    }).toEqual(before); // same rows, same password hashes
  });

  it("rejects missing or weak SEED_* variables, naming each one", () => {
    expect(() => seedConfigFromEnv({ SEED_ADMIN_EMAIL: "no-es-correo", SEED_ADMIN_PASSWORD: "corta" })).toThrow(
      /SEED_ADMIN_EMAIL[\s\S]*SEED_ADMIN_PASSWORD[\s\S]*SEED_CASHIER_EMAIL[\s\S]*SEED_CASHIER_PASSWORD/,
    );
  });
});
