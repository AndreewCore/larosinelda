import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient, type Client } from "@libsql/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// 0002 is hand-written (D-024): it must upgrade a database that already holds
// phase 1–2 data without losing rows or the foreign keys that point at supplies.

const MIGRATIONS = fileURLToPath(new URL("../../drizzle", import.meta.url));

/** Runs one migration file statement by statement, as the Drizzle migrator splits it. */
async function apply(client: Client, file: string): Promise<void> {
  const statements = readFileSync(join(MIGRATIONS, file), "utf8").split("--> statement-breakpoint");
  for (const statement of statements) if (statement.trim()) await client.execute(statement);
}

let dir: string;
let client: Client;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "rosinelda-mig-"));
  client = createClient({ url: `file:${join(dir, "m.db")}` });
  await client.execute("PRAGMA foreign_keys = ON");
  await apply(client, "0000_init_schema.sql");
  await apply(client, "0001_append_only_triggers.sql");
  await client.execute("INSERT INTO categories (name, slug) VALUES ('Copas', 'copas')");
  await client.execute("INSERT INTO products (category_id, name, price_cents) VALUES (1, 'Copa', 400)");
  await client.execute("INSERT INTO supplies (name, unit, stock_qty, min_stock, last_movement_seq) VALUES ('Helado', 'g', 500, 100, 1)");
  await client.execute(
    "INSERT INTO inventory_movements (supply_id, supply_seq, type, direction, quantity, balance_after) VALUES (1, 1, 'INITIAL', 1, 500, 500)",
  );
  await client.execute("INSERT INTO recipe_items (product_id, supply_id, quantity) VALUES (1, 1, 80)");
});

afterEach(() => {
  client.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("0002_supplies_version on a database with data", () => {
  it("adds version = 1 to existing supplies and keeps rows, references and the append-only trigger", async () => {
    await apply(client, "0002_supplies_version.sql");
    const supply = (await client.execute("SELECT name, stock_qty, min_stock, last_movement_seq, version FROM supplies")).rows;
    expect(supply.map((r) => ({ ...r }))).toEqual([{ name: "Helado", stock_qty: 500, min_stock: 100, last_movement_seq: 1, version: 1 }]);
    expect((await client.execute("PRAGMA foreign_key_check")).rows).toEqual([]);
    expect((await client.execute("SELECT count(*) AS n FROM recipe_items")).rows[0].n).toBe(1);
    await expect(client.execute("UPDATE inventory_movements SET quantity = 1")).rejects.toThrow(/append-only|not allowed/i);
  });

  it("the new column refuses a version below 1 and the supply name stays unique", async () => {
    await apply(client, "0002_supplies_version.sql");
    await expect(client.execute("UPDATE supplies SET version = 0")).rejects.toThrow("CHECK constraint failed: supplies_version_positive");
    await expect(client.execute("INSERT INTO supplies (name, unit) VALUES ('Helado', 'g')")).rejects.toThrow(/UNIQUE/);
  });

  it("a supply referenced by a recipe still cannot be removed (foreign keys survived)", async () => {
    await apply(client, "0002_supplies_version.sql");
    await expect(client.execute("DELETE FROM supplies WHERE id = 1")).rejects.toThrow(/FOREIGN KEY/);
  });
});

// 0008 is hand-written (D-043): it must upgrade a database at 0007 that already
// holds users, sessions and D-034 rate-limit rows, adding only (expand/contract):
// v1.3.3 keeps running against it until v1.4.0 is deployed.
describe("0008_users_must_change_password_login_attempts on a database with 0007 data", () => {
  const UP_TO_0007 = [
    "0002_supplies_version.sql",
    "0003_shop_info_city.sql",
    "0004_login_failures.sql",
    "0005_shop_info_featured_product.sql",
    "0006_shop_info_links_video.sql",
    "0007_shop_info_drop_whatsapp.sql",
  ];
  const HASH = "scrypt$32768$8$1$c2FsdHNhbHQ$a2V5a2V5a2V5a2V5a2V5a2V5a2V5a2V5";

  beforeEach(async () => {
    for (const file of UP_TO_0007) await apply(client, file);
    await client.execute(`INSERT INTO users (email, name, role, password_hash) VALUES ('admin@rosinelda.test', 'Ana', 'ADMIN', '${HASH}')`);
    await client.execute(`INSERT INTO users (email, name, role, password_hash, active) VALUES ('baja@rosinelda.test', 'Berta', 'CASHIER', '${HASH}', 0)`);
    await client.execute(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ('${"a".repeat(64)}', 1, 9999999999999)`);
    await client.execute(`INSERT INTO login_failures (bucket, failed_at) VALUES ('${"b".repeat(64)}', 1)`);
  });

  it("keeps every user (with must_change_password = 0), their sessions and the old rate-limit rows", async () => {
    await apply(client, "0008_users_must_change_password_login_attempts.sql");
    const rows = (await client.execute("SELECT email, active, must_change_password FROM users ORDER BY id")).rows.map((r) => ({ ...r }));
    expect(rows).toEqual([
      { email: "admin@rosinelda.test", active: 1, must_change_password: 0 },
      { email: "baja@rosinelda.test", active: 0, must_change_password: 0 },
    ]);
    expect((await client.execute("SELECT count(*) AS n FROM sessions")).rows[0].n).toBe(1);
    expect((await client.execute("SELECT count(*) AS n FROM login_failures")).rows[0].n).toBe(1);
    expect((await client.execute("PRAGMA foreign_key_check")).rows).toEqual([]);
    expect((await client.execute("PRAGMA integrity_check")).rows[0].integrity_check).toBe("ok");
  });

  it("v1.3.3's writes still work: an INSERT without the new column, the old table and session cascade", async () => {
    await apply(client, "0008_users_must_change_password_login_attempts.sql");
    await client.execute(`INSERT INTO users (email, name, role, password_hash) VALUES ('nuevo@rosinelda.test', 'Nuevo', 'CASHIER', '${HASH}')`);
    expect((await client.execute("SELECT must_change_password FROM users WHERE email = 'nuevo@rosinelda.test'")).rows[0].must_change_password).toBe(0);
    await client.execute(`INSERT INTO login_failures (bucket, failed_at) VALUES ('${"c".repeat(64)}', 2)`);
    await client.execute("DELETE FROM users WHERE id = 1");
    expect((await client.execute("SELECT count(*) AS n FROM sessions")).rows[0].n).toBe(0);
  });

  it("the new column and table enforce their CHECKs, and the attempts index exists", async () => {
    await apply(client, "0008_users_must_change_password_login_attempts.sql");
    await expect(client.execute("UPDATE users SET must_change_password = 2")).rejects.toThrow("CHECK constraint failed: users_must_change_password_bool");
    const insert = (kind: string, key: string, success: number) =>
      client.execute({ sql: "INSERT INTO login_attempts (key_kind, key, at, success) VALUES (?, ?, 1, ?)", args: [kind, key, success] });
    await insert("email", "d".repeat(64), 0);
    await insert("ip", "e".repeat(64), 1);
    await expect(insert("user", "d".repeat(64), 0)).rejects.toThrow("login_attempts_key_kind_check");
    await expect(insert("ip", "203.0.113.7".padEnd(64, "0"), 0)).rejects.toThrow("login_attempts_key_hex");
    await expect(insert("ip", "f".repeat(64), 2)).rejects.toThrow("login_attempts_success_bool");
    const indexes = (await client.execute("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'login_attempts'")).rows.map((r) => r.name);
    expect(indexes).toEqual(expect.arrayContaining(["login_attempts_kind_key_at_idx", "login_attempts_at_idx"]));
    const plan = (await client.execute(`EXPLAIN QUERY PLAN SELECT at, success FROM login_attempts WHERE key_kind = 'ip' AND key = '${"e".repeat(64)}' AND at > 0`)).rows;
    expect(JSON.stringify(plan)).toContain("login_attempts_kind_key_at_idx");
  });
});
