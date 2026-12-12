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
