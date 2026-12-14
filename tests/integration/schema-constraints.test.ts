import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDatabase, type TestDatabase } from "./helpers/test-db";
import {
  createSale,
  hex64,
  insertRow,
  next,
  saleRow,
  seedBaseline,
  updateRow,
  validRow,
  type Baseline,
  type Row,
} from "./helpers/rows";

let t: TestDatabase;
let b: Baseline;

beforeAll(async () => {
  t = await createTestDatabase();
  b = await seedBaseline(t.client);
});
afterAll(() => t.close());

const SINGLETONS = new Set(["settings", "shop_info", "invoice_sequence"]);

/**
 * Extra columns that keep a row valid when a nullable FK/UNIQUE column is set,
 * so the probe hits the intended constraint and not a CHECK first.
 */
const COLUMN_CONTEXT: Record<string, (b: Baseline) => Row> = {
  "checkout_operations.sale_id": () => ({ state: "COMPLETED", result_status: 201, result_body: "{}" }),
  "payment_attempts.sale_id": () => ({ status: "APPROVED", simulated_decision: "APPROVED" }),
  "sales.voided_by": () => ({ status: "VOIDED", voided_at: 1 }),
  "invoices.voided_by": () => ({ status: "VOIDED", void_reason: "Error de digitación", voided_at: 1 }),
  "inventory_movements.sale_id": (b) => ({ type: "SALE_OUT", direction: -1, sale_item_id: b.saleItem }),
  "inventory_movements.sale_item_id": (b) => ({ type: "SALE_OUT", direction: -1, sale_id: b.sale }),
  "inventory_movements.reverses_movement_id": (b) => ({ type: "VOID_RETURN", direction: 1, sale_id: b.sale }),
};

/**
 * A fresh valid row for any non-singleton table. Rows whose UNIQUE keys include
 * a sale or product get a new one, so they never collide with the baseline.
 */
async function buildRow(table: string): Promise<Row> {
  switch (table) {
    case "sales": {
      const op = await insertRow(t.client, "checkout_operations", validRow.checkout_operations(b));
      return saleRow(b, op);
    }
    case "invoices":
    case "sale_items": {
      const { sale } = await createSale(t.client, b);
      return { ...validRow[table](b), sale_id: sale };
    }
    case "recipe_items": {
      const product = await insertRow(t.client, "products", validRow.products(b));
      return { ...validRow.recipe_items(b), product_id: product };
    }
    default:
      return validRow[table](b);
  }
}

/** Runs a write and returns the constraint error message (fails the test if it succeeds). */
async function rejection(write: () => Promise<unknown>): Promise<string> {
  try {
    await write();
  } catch (e) {
    const msg = String((e as Error).message);
    expect((e as { code?: string }).code, msg).toBe("SQLITE_CONSTRAINT");
    return msg;
  }
  throw new Error("expected the write to be rejected by a constraint");
}

/** Tables created by the migrations (excluding SQLite and Drizzle internals). */
async function userTables(): Promise<string[]> {
  const res = await t.client.execute(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> '__drizzle_migrations' ORDER BY name",
  );
  return res.rows.map((r) => String(r.name));
}

describe("positive control", () => {
  it("a valid row of every table is accepted", async () => {
    for (const table of await userTables()) {
      if (SINGLETONS.has(table)) continue;
      await expect(insertRow(t.client, table, await buildRow(table)), table).resolves.toBeGreaterThan(0);
    }
  });

  it("foreign keys are enforced on every pooled connection", async () => {
    const res = await Promise.all(
      Array.from({ length: 4 }, () => t.client.execute("PRAGMA foreign_keys")),
    );
    expect(res.map((r) => Number(r.rows[0].foreign_keys))).toEqual([1, 1, 1, 1]);
  });
});

type CheckCase = {
  constraint: string;
  table: string;
  /** Override applied to a fresh valid row and inserted. */
  insert?: Row | ((b: Baseline) => Row);
  /** Or: update an existing row by id. */
  update?: { id: (b: Baseline) => number; set: Row };
};

const CHECK_CASES: CheckCase[] = [
  // users
  { constraint: "users_role_check", table: "users", insert: { role: "ROOT" } },
  { constraint: "users_email_normalized", table: "users", insert: { email: "Admin@Rosinelda.test" } },
  { constraint: "users_email_normalized", table: "users", insert: { email: " pad@rosinelda.test" } },
  { constraint: "users_name_not_blank", table: "users", insert: { name: "   " } },
  { constraint: "users_password_hash_format", table: "users", insert: { password_hash: "plaintext" } },
  { constraint: "users_active_bool", table: "users", insert: { active: 2 } },
  { constraint: "users_must_change_password_bool", table: "users", insert: { must_change_password: 2 } },
  // sessions
  { constraint: "sessions_token_hash_hex", table: "sessions", insert: { token_hash: "abc" } },
  { constraint: "sessions_token_hash_hex", table: "sessions", insert: { token_hash: "A".repeat(64) } },
  { constraint: "sessions_expiry_after_creation", table: "sessions", insert: { created_at: 2_000, expires_at: 2_000 } },
  // login_failures (D-034): only SHA-256 digests, never an e-mail or an IP in clear
  { constraint: "login_failures_bucket_hex", table: "login_failures", insert: { bucket: "admin@rosinelda.test" } },
  { constraint: "login_failures_bucket_hex", table: "login_failures", insert: { bucket: "B".repeat(64) } },
  // login_attempts (D-043): HMAC keys only, a closed key kind and a 0/1 outcome
  { constraint: "login_attempts_key_kind_check", table: "login_attempts", insert: { key_kind: "user" } },
  { constraint: "login_attempts_key_hex", table: "login_attempts", insert: { key: "203.0.113.7" } },
  { constraint: "login_attempts_key_hex", table: "login_attempts", insert: { key: "E".repeat(64) } },
  { constraint: "login_attempts_success_bool", table: "login_attempts", insert: { success: 2 } },
  // settings / shop_info / promotions
  { constraint: "settings_single_row", table: "settings", insert: { id: 2 } },
  { constraint: "settings_iva_rate_range", table: "settings", update: { id: () => 1, set: { iva_rate_bp: 10_001 } } },
  { constraint: "settings_iva_rate_range", table: "settings", update: { id: () => 1, set: { iva_rate_bp: -1 } } },
  { constraint: "settings_version_positive", table: "settings", update: { id: () => 1, set: { version: 0 } } },
  { constraint: "shop_info_single_row", table: "shop_info", insert: { id: 2, name: "Otra" } },
  { constraint: "shop_info_name_not_blank", table: "shop_info", update: { id: () => 1, set: { name: " " } } },
  { constraint: "promotions_title_not_blank", table: "promotions", insert: { title: "" } },
  { constraint: "promotions_active_bool", table: "promotions", insert: { active: 5 } },
  { constraint: "promotions_window_order", table: "promotions", insert: { starts_at: 2_000, ends_at: 1_000 } },
  // catalog
  { constraint: "categories_name_not_blank", table: "categories", insert: { name: " " } },
  { constraint: "categories_slug_format", table: "categories", insert: { slug: "Helados" } },
  { constraint: "categories_slug_format", table: "categories", insert: { slug: "" } },
  { constraint: "categories_active_bool", table: "categories", insert: { active: 9 } },
  { constraint: "products_name_not_blank", table: "products", insert: { name: "  " } },
  { constraint: "products_price_non_negative", table: "products", insert: { price_cents: -1 } },
  { constraint: "products_active_bool", table: "products", insert: { active: 3 } },
  { constraint: "products_version_positive", table: "products", insert: { version: 0 } },
  { constraint: "recipe_items_quantity_positive", table: "recipe_items", insert: { quantity: 0 } },
  // inventory
  { constraint: "supplies_name_not_blank", table: "supplies", insert: { name: "" } },
  { constraint: "supplies_unit_check", table: "supplies", insert: { unit: "kg" } },
  { constraint: "supplies_stock_non_negative", table: "supplies", insert: { stock_qty: -1 } },
  { constraint: "supplies_stock_non_negative", table: "supplies", update: { id: (b) => b.supply, set: { stock_qty: -5 } } },
  { constraint: "supplies_min_stock_non_negative", table: "supplies", insert: { min_stock: -1 } },
  { constraint: "supplies_last_movement_seq_non_negative", table: "supplies", insert: { last_movement_seq: -1 } },
  { constraint: "supplies_active_bool", table: "supplies", insert: { active: 2 } },
  { constraint: "supplies_version_positive", table: "supplies", insert: { version: 0 } },
  { constraint: "supplies_version_positive", table: "supplies", update: { id: (b) => b.supply, set: { version: 0 } } },
  { constraint: "inventory_movements_type_check", table: "inventory_movements", insert: { type: "LOSS" } },
  { constraint: "inventory_movements_direction_check", table: "inventory_movements", insert: { direction: 0 } },
  { constraint: "inventory_movements_quantity_positive", table: "inventory_movements", insert: { quantity: 0 } },
  { constraint: "inventory_movements_balance_non_negative", table: "inventory_movements", insert: { balance_after: -1 } },
  { constraint: "inventory_movements_supply_seq_positive", table: "inventory_movements", insert: { supply_seq: 0 } },
  { constraint: "inventory_movements_sale_out_shape", table: "inventory_movements", insert: { type: "SALE_OUT", direction: -1 } },
  { constraint: "inventory_movements_sale_out_shape", table: "inventory_movements", insert: (b) => ({ type: "SALE_OUT", direction: 1, sale_id: b.sale, sale_item_id: b.saleItem }) },
  { constraint: "inventory_movements_void_return_shape", table: "inventory_movements", insert: (b) => ({ type: "VOID_RETURN", direction: 1, sale_id: b.sale }) },
  { constraint: "inventory_movements_void_return_shape", table: "inventory_movements", insert: (b) => ({ type: "VOID_RETURN", direction: -1, sale_id: b.sale, reverses_movement_id: b.saleOut }) },
  { constraint: "inventory_movements_reverses_only_void_return", table: "inventory_movements", insert: (b) => ({ reverses_movement_id: b.saleOut }) },
  { constraint: "inventory_movements_sale_link_only_sale_types", table: "inventory_movements", insert: (b) => ({ sale_id: b.sale }) },
  { constraint: "inventory_movements_adjust_reason", table: "inventory_movements", insert: { type: "ADJUST" } },
  { constraint: "inventory_movements_adjust_reason", table: "inventory_movements", insert: { type: "ADJUST", reason: "   " } },
  { constraint: "inventory_movements_inbound_direction", table: "inventory_movements", insert: { type: "INITIAL", direction: -1 } },
  // customers
  { constraint: "customers_id_type_check", table: "customers", insert: { id_type: "DNI" } },
  { constraint: "customers_id_number_format", table: "customers", insert: { id_number: "123456789" } },
  { constraint: "customers_id_number_format", table: "customers", insert: { id_type: "RUC", id_number: "1234567890" } },
  { constraint: "customers_id_number_format", table: "customers", insert: { id_number: "12345678AB" } },
  { constraint: "customers_name_not_blank", table: "customers", insert: { name: " " } },
  // checkout operations
  { constraint: "checkout_operations_state_check", table: "checkout_operations", insert: { state: "DONE", result_status: 200, result_body: "{}" } },
  { constraint: "checkout_operations_key_length", table: "checkout_operations", insert: { idempotency_key: "short" } },
  { constraint: "checkout_operations_request_hash_hex", table: "checkout_operations", insert: { request_hash: "xyz" } },
  { constraint: "checkout_operations_generation_positive", table: "checkout_operations", insert: { generation: 0 } },
  { constraint: "checkout_operations_terminal_has_result", table: "checkout_operations", insert: { state: "FAILED" } },
  { constraint: "checkout_operations_terminal_has_result", table: "checkout_operations", insert: { state: "REJECTED", result_body: "{}" } },
  { constraint: "checkout_operations_sale_iff_completed", table: "checkout_operations", insert: { state: "COMPLETED", result_status: 201, result_body: "{}" } },
  // payment attempts
  { constraint: "payment_attempts_method_check", table: "payment_attempts", insert: { method: "CRYPTO", tendered_cents: null, change_cents: null } },
  { constraint: "payment_attempts_status_check", table: "payment_attempts", insert: { status: "DONE" } },
  { constraint: "payment_attempts_decision_check", table: "payment_attempts", insert: { simulated_decision: "MAYBE" } },
  { constraint: "payment_attempts_failure_code_check", table: "payment_attempts", insert: { status: "CHECKOUT_FAILED", failure_code: "OOPS" } },
  { constraint: "payment_attempts_test_card_check", table: "payment_attempts", insert: { method: "TEST_CARD", tendered_cents: null, change_cents: null, test_card_id: "REAL_VISA" } },
  { constraint: "payment_attempts_generation_positive", table: "payment_attempts", insert: { operation_generation: 0 } },
  { constraint: "payment_attempts_amount_non_negative", table: "payment_attempts", insert: { method: "TRANSFER", tendered_cents: null, change_cents: null, transfer_reference: "REF1", amount_cents: -1 } },
  { constraint: "payment_attempts_approved_has_sale", table: "payment_attempts", insert: { status: "APPROVED", simulated_decision: "APPROVED" } },
  { constraint: "payment_attempts_sale_only_if_approved", table: "payment_attempts", insert: { status: "PENDING", sale_id: 999_999 } },
  { constraint: "payment_attempts_rejected_is_declined", table: "payment_attempts", insert: { status: "REJECTED", simulated_decision: "APPROVED" } },
  { constraint: "payment_attempts_failure_iff_checkout_failed", table: "payment_attempts", insert: { status: "CHECKOUT_FAILED" } },
  { constraint: "payment_attempts_failure_iff_checkout_failed", table: "payment_attempts", insert: { status: "PENDING", failure_code: "DB_ERROR" } },
  { constraint: "payment_attempts_test_card_iff_method", table: "payment_attempts", insert: { test_card_id: "DEMO_APPROVED" } },
  { constraint: "payment_attempts_test_card_iff_method", table: "payment_attempts", insert: { method: "TEST_CARD", tendered_cents: null, change_cents: null } },
  { constraint: "payment_attempts_transfer_iff_method", table: "payment_attempts", insert: { method: "TRANSFER", tendered_cents: null, change_cents: null } },
  { constraint: "payment_attempts_cash_fields", table: "payment_attempts", insert: { tendered_cents: null } },
  { constraint: "payment_attempts_cash_change_identity", table: "payment_attempts", insert: { tendered_cents: 1_000, change_cents: 499 } },
  { constraint: "payment_attempts_cash_change_identity", table: "payment_attempts", insert: { tendered_cents: 400, change_cents: -100 } },
  // sales
  { constraint: "sales_status_check", table: "sales", insert: { status: "OPEN" } },
  { constraint: "sales_kitchen_status_check", table: "sales", insert: { kitchen_status: "COOKING" } },
  { constraint: "sales_discount_type_check", table: "sales", insert: { discount_type: "BOGO" } },
  { constraint: "sales_discount_value_range", table: "sales", insert: { discount_type: "NONE", discount_value: 5 } },
  { constraint: "sales_discount_value_range", table: "sales", insert: { discount_type: "PERCENT", discount_value: 0 } },
  { constraint: "sales_discount_value_range", table: "sales", insert: { discount_type: "PERCENT", discount_value: 10_001 } },
  { constraint: "sales_discount_value_range", table: "sales", insert: { discount_type: "AMOUNT", discount_value: 0 } },
  { constraint: "sales_amounts_non_negative", table: "sales", insert: { iva_cents: -1, total_cents: 299 } },
  { constraint: "sales_discount_within_subtotal", table: "sales", insert: { subtotal_cents: 100, discount_cents: 150, iva_cents: 60, total_cents: 10 } },
  { constraint: "sales_total_identity", table: "sales", insert: { total_cents: 346 } },
  { constraint: "sales_iva_rate_range", table: "sales", insert: { iva_rate_bp: 10_001 } },
  { constraint: "sales_settings_version_positive", table: "sales", insert: { settings_version: 0 } },
  { constraint: "sales_void_fields", table: "sales", insert: { status: "VOIDED" } },
  { constraint: "sales_void_fields", table: "sales", insert: (b) => ({ voided_at: 1, voided_by: b.admin }) },
  // sale items
  { constraint: "sale_items_quantity_range", table: "sale_items", insert: { quantity: 0, line_subtotal_cents: 0, line_total_cents: 0 } },
  { constraint: "sale_items_quantity_range", table: "sale_items", insert: { quantity: 100, line_subtotal_cents: 15_000, line_total_cents: 15_000 } },
  { constraint: "sale_items_unit_price_non_negative", table: "sale_items", insert: { unit_price_cents: -1, quantity: 1, line_subtotal_cents: -1, line_total_cents: -1, line_discount_cents: -1 } },
  { constraint: "sale_items_product_version_positive", table: "sale_items", insert: { product_version: 0 } },
  { constraint: "sale_items_subtotal_identity", table: "sale_items", insert: { line_subtotal_cents: 301, line_total_cents: 301 } },
  { constraint: "sale_items_discount_range", table: "sale_items", insert: { line_discount_cents: 400, line_total_cents: -100 } },
  { constraint: "sale_items_discount_range", table: "sale_items", insert: { line_discount_cents: -1, line_total_cents: 301 } },
  { constraint: "sale_items_total_identity", table: "sale_items", insert: { line_total_cents: 299 } },
  // invoices
  { constraint: "invoices_status_check", table: "invoices", insert: { status: "DRAFT" } },
  { constraint: "invoices_payment_method_check", table: "invoices", insert: { payment_method: "CHEQUE" } },
  { constraint: "invoices_number_format", table: "invoices", insert: { number: "F-0001" } },
  { constraint: "invoices_sequence_positive", table: "invoices", insert: { sequence_value: 0 } },
  { constraint: "invoices_final_consumer_bool", table: "invoices", insert: { is_final_consumer: 2 } },
  { constraint: "invoices_customer_snapshot", table: "invoices", insert: { is_final_consumer: 1, customer_id_type: "CEDULA", customer_id_number: "1234567890" } },
  { constraint: "invoices_customer_snapshot", table: "invoices", insert: { is_final_consumer: 0 } },
  { constraint: "invoices_amounts_non_negative", table: "invoices", insert: { iva_cents: -1, total_cents: 299 } },
  { constraint: "invoices_total_identity", table: "invoices", insert: { total_cents: 344 } },
  { constraint: "invoices_iva_rate_range", table: "invoices", insert: { iva_rate_bp: -1 } },
  { constraint: "invoices_void_requires_reason", table: "invoices", insert: (b) => ({ status: "VOIDED", voided_at: 1, voided_by: b.admin }) },
  { constraint: "invoices_void_requires_reason", table: "invoices", insert: (b) => ({ status: "VOIDED", void_reason: "   ", voided_at: 1, voided_by: b.admin }) },
  { constraint: "invoices_issued_has_no_void_fields", table: "invoices", insert: { void_reason: "No debería estar" } },
  // invoice sequence
  { constraint: "invoice_sequence_single_row", table: "invoice_sequence", insert: { id: 2 } },
  { constraint: "invoice_sequence_establishment_format", table: "invoice_sequence", update: { id: () => 1, set: { establishment: "1" } } },
  { constraint: "invoice_sequence_emission_point_format", table: "invoice_sequence", update: { id: () => 1, set: { emission_point: "A01" } } },
  { constraint: "invoice_sequence_last_value_range", table: "invoice_sequence", update: { id: () => 1, set: { last_value: -1 } } },
];

describe("CHECK constraints", () => {
  it.each(CHECK_CASES.map((c) => [c.constraint, c] as const))("%s rejects invalid data", async (_name, c) => {
    const message = await rejection(async () => {
      if (c.update) return updateRow(t.client, c.table, c.update.id(b), c.update.set);
      const override = typeof c.insert === "function" ? c.insert(b) : (c.insert ?? {});
      const base = SINGLETONS.has(c.table) ? {} : await buildRow(c.table);
      return insertRow(t.client, c.table, { ...base, ...override });
    });
    expect(message).toContain(`CHECK constraint failed: ${c.constraint}`);
  });

  it("every CHECK declared in the migrated schema has at least one case", async () => {
    const res = await t.client.execute("SELECT sql FROM sqlite_master WHERE type = 'table' AND sql IS NOT NULL");
    const declared = res.rows.flatMap((r) => [...String(r.sql).matchAll(/CONSTRAINT "([^"]+)" CHECK/g)].map((m) => m[1]));
    expect(declared.length).toBeGreaterThan(90);
    const covered = new Set(CHECK_CASES.map((c) => c.constraint));
    expect(declared.filter((name) => !covered.has(name))).toEqual([]);
  });
});

describe("UNIQUE constraints", () => {
  it("every unique index rejects a duplicate of an existing row", async () => {
    let probed = 0;
    for (const table of await userTables()) {
      const indexes = await t.client.execute(`PRAGMA index_list("${table}")`);
      for (const idx of indexes.rows.filter((r) => Number(r.unique) === 1 && r.origin !== "pk")) {
        const cols = (await t.client.execute(`PRAGMA index_info("${String(idx.name)}")`)).rows.map((r) => String(r.name));
        const existing = await t.client.execute(
          `SELECT ${cols.map((c) => `"${c}"`).join(", ")} FROM "${table}" WHERE ${cols.map((c) => `"${c}" IS NOT NULL`).join(" AND ")} LIMIT 1`,
        );
        expect(existing.rows.length, `${table}(${cols}) needs a baseline row`).toBe(1);
        const duplicate = Object.fromEntries(cols.map((c) => [c, existing.rows[0][c] as Row[string]]));
        const context = Object.assign({}, ...cols.map((c) => COLUMN_CONTEXT[`${table}.${c}`]?.(b) ?? {}));
        const message = await rejection(async () =>
          insertRow(t.client, table, { ...(await buildRow(table)), ...context, ...duplicate }),
        );
        expect(message).toContain(`UNIQUE constraint failed: ${cols.map((c) => `${table}.${c}`).join(", ")}`);
        probed++;
      }
    }
    expect(probed).toBe(17);
  });
});

describe("FOREIGN KEY constraints", () => {
  it("every foreign key rejects a reference to a missing row", async () => {
    let probed = 0;
    for (const table of await userTables()) {
      const fks = await t.client.execute(`PRAGMA foreign_key_list("${table}")`);
      for (const fk of fks.rows) {
        const col = String(fk.from);
        const context = COLUMN_CONTEXT[`${table}.${col}`]?.(b) ?? {};
        const message = await rejection(async () =>
          SINGLETONS.has(table)
            ? updateRow(t.client, table, 1, { [col]: 999_999 })
            : insertRow(t.client, table, { ...(await buildRow(table)), ...context, [col]: 999_999 }),
        );
        expect(message, `${table}.${col}`).toContain("FOREIGN KEY constraint failed");
        probed++;
      }
    }
    expect(probed).toBe(25); // 0005 added shop_info.featured_product_id and 0009 shop_info.daily_product_id → products (D-035, D-045)
  });
});

describe("NOT NULL constraints", () => {
  it("every NOT NULL column without a default rejects a missing value", async () => {
    let probed = 0;
    for (const table of await userTables()) {
      if (SINGLETONS.has(table)) continue;
      const cols = await t.client.execute(`PRAGMA table_info("${table}")`);
      for (const col of cols.rows.filter((c) => Number(c.notnull) === 1 && c.dflt_value === null && Number(c.pk) === 0)) {
        const name = String(col.name);
        const message = await rejection(async () =>
          insertRow(t.client, table, { ...(await buildRow(table)), [name]: null }),
        );
        expect(message).toContain(`NOT NULL constraint failed: ${table}.${name}`);
        probed++;
      }
    }
    expect(probed).toBeGreaterThan(60);
  });
});

describe("append-only triggers (T1)", () => {
  const HISTORICAL = ["sales", "sale_items", "invoices", "payment_attempts", "checkout_operations", "inventory_movements"];

  it.each(HISTORICAL)("DELETE on %s is aborted", async (table) => {
    await expect(t.client.execute(`DELETE FROM "${table}"`)).rejects.toThrow(/physical DELETE is not allowed/);
    const count = await t.client.execute(`SELECT count(*) AS n FROM "${table}"`);
    expect(Number(count.rows[0].n)).toBeGreaterThan(0);
  });

  it("UPDATE on inventory_movements is aborted", async () => {
    await expect(
      t.client.execute({ sql: "UPDATE inventory_movements SET quantity = quantity + 1 WHERE id = ?", args: [b.saleOut] }),
    ).rejects.toThrow(/append-only: UPDATE is not allowed/);
  });

  it("sales and invoices can still change state (voiding is an UPDATE)", async () => {
    const { sale } = await createSale(t.client, b);
    await updateRow(t.client, "sales", sale, { status: "VOIDED", voided_at: Date.now(), voided_by: b.admin });
    const row = await t.client.execute({ sql: "SELECT status FROM sales WHERE id = ?", args: [sale] });
    expect(row.rows[0].status).toBe("VOIDED");
  });

  it("deleting a user cascades to their sessions only", async () => {
    const user = await insertRow(t.client, "users", validRow.users(b));
    await insertRow(t.client, "sessions", { token_hash: hex64(next()), user_id: user, created_at: 1, expires_at: 2 });
    await t.client.execute({ sql: "DELETE FROM users WHERE id = ?", args: [user] });
    const left = await t.client.execute({ sql: "SELECT count(*) AS n FROM sessions WHERE user_id = ?", args: [user] });
    expect(Number(left.rows[0].n)).toBe(0);
  });
});
