import type { Client, InValue } from "@libsql/client";

export type Row = Record<string, InValue>;

/** Inserts a row with raw SQL so tests exercise the constraints, not the ORM. */
export async function insertRow(client: Client, table: string, row: Row): Promise<number> {
  const cols = Object.keys(row);
  const res = await client.execute({
    sql: `INSERT INTO "${table}" (${cols.map((c) => `"${c}"`).join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`,
    args: cols.map((c) => row[c]),
  });
  return Number(res.lastInsertRowid);
}

/** Updates the row with the given id using raw SQL. */
export async function updateRow(client: Client, table: string, id: number, set: Row): Promise<void> {
  const cols = Object.keys(set);
  await client.execute({
    sql: `UPDATE "${table}" SET ${cols.map((c) => `"${c}" = ?`).join(", ")} WHERE id = ?`,
    args: [...cols.map((c) => set[c]), id],
  });
}

/** 64-char lower-case hex string unique per seed, as SHA-256 digests look. */
export function hex64(seed: number): string {
  return seed.toString(16).padStart(64, "0");
}

export type Baseline = {
  admin: number;
  cashier: number;
  category: number;
  product: number;
  supply: number;
  customer: number;
  operation: number;
  sale: number;
  saleItem: number;
  attempt: number;
  invoice: number;
  saleOut: number;
};

let counter = 1_000;
/** Monotonic counter for unique values across a test file. */
export const next = () => ++counter;

/**
 * Valid rows per table, built around the baseline ids. Each call returns
 * fresh unique values, so inserting one must succeed (positive control).
 */
export const validRow: Record<string, (b: Baseline) => Row> = {
  users: () => ({ email: `u${next()}@rosinelda.test`, name: "Usuario", role: "CASHIER", password_hash: "scrypt$x" }),
  sessions: (b) => ({ token_hash: hex64(next()), user_id: b.admin, created_at: 1_000, expires_at: 2_000 }),
  login_failures: () => ({ bucket: hex64(next()), failed_at: 1_000 }),
  login_attempts: () => ({ key_kind: "ip", key: hex64(next()), at: 1_000, success: 0 }),
  promotions: () => ({ title: "Promo", active: 1 }),
  categories: () => ({ name: "Categoría", slug: `cat-${next()}` }),
  products: (b) => ({ category_id: b.category, name: `Producto ${next()}`, price_cents: 150 }),
  supplies: () => ({ name: `Insumo ${next()}`, unit: "g" }),
  recipe_items: (b) => ({ product_id: b.product, supply_id: b.supply, quantity: 10 }),
  customers: () => ({ id_type: "CEDULA", id_number: String(1_000_000_000 + next()), name: "Cliente Demo" }),
  checkout_operations: (b) => ({
    idempotency_key: `key-${next()}`,
    request_hash: hex64(next()),
    cashier_id: b.cashier,
    lease_expires_at_ms: 1_000,
  }),
  payment_attempts: (b) => ({
    operation_id: b.operation,
    operation_generation: 1,
    method: "CASH",
    amount_cents: 500,
    tendered_cents: 1_000,
    change_cents: 500,
  }),
  sales: () => {
    throw new Error("use createSale(): a sale needs its own checkout operation");
  },
  sale_items: (b) => ({
    sale_id: b.sale,
    product_id: b.product,
    product_name: "Producto",
    category_name: "Categoría",
    product_version: 1,
    unit_price_cents: 150,
    quantity: 2,
    line_subtotal_cents: 300,
    line_discount_cents: 0,
    line_total_cents: 300,
  }),
  invoices: (b) => {
    const seq = next();
    return {
      number: `001-001-${String(seq).padStart(9, "0")}`,
      sequence_value: seq,
      sale_id: b.sale,
      is_final_consumer: 1,
      customer_name: "Consumidor final",
      subtotal_cents: 300,
      discount_cents: 0,
      iva_cents: 45,
      total_cents: 345,
      iva_rate_bp: 1500,
      payment_method: "CASH",
    };
  },
  inventory_movements: (b) => ({
    supply_id: b.supply,
    supply_seq: next(),
    type: "IN",
    direction: 1,
    quantity: 5,
    balance_after: 5,
  }),
};

/** Valid sale columns for a given checkout operation (subtotal 300, IVA 45, total 345). */
export function saleRow(b: Baseline, operationId: number): Row {
  return {
    checkout_operation_id: operationId,
    cashier_id: b.cashier,
    subtotal_cents: 300,
    discount_cents: 0,
    iva_cents: 45,
    total_cents: 345,
    iva_rate_bp: 1500,
    settings_version: 1,
  };
}

/** Creates a checkout operation plus its sale and marks the operation COMPLETED. */
export async function createSale(client: Client, b: Pick<Baseline, "cashier">): Promise<{ operation: number; sale: number }> {
  const operation = await insertRow(client, "checkout_operations", validRow.checkout_operations(b as Baseline));
  const sale = await insertRow(client, "sales", saleRow(b as Baseline, operation));
  await updateRow(client, "checkout_operations", operation, {
    state: "COMPLETED",
    sale_id: sale,
    result_status: 201,
    result_body: "{}",
  });
  return { operation, sale };
}

/** Inserts one valid row of every table so constraints can be probed against real data. */
export async function seedBaseline(client: Client): Promise<Baseline> {
  const b = {} as Baseline;
  b.admin = await insertRow(client, "users", { ...validRow.users(b), role: "ADMIN" });
  b.cashier = await insertRow(client, "users", validRow.users(b));
  await insertRow(client, "settings", { id: 1 });
  await insertRow(client, "shop_info", { id: 1, name: "La Rosinelda" });
  await insertRow(client, "invoice_sequence", { id: 1 });
  b.category = await insertRow(client, "categories", validRow.categories(b));
  b.product = await insertRow(client, "products", validRow.products(b));
  b.supply = await insertRow(client, "supplies", validRow.supplies(b));
  await insertRow(client, "recipe_items", validRow.recipe_items(b));
  b.customer = await insertRow(client, "customers", validRow.customers(b));
  await insertRow(client, "sessions", validRow.sessions(b));
  await insertRow(client, "promotions", validRow.promotions(b));
  const { operation, sale } = await createSale(client, b);
  b.operation = operation;
  b.sale = sale;
  b.saleItem = await insertRow(client, "sale_items", validRow.sale_items(b));
  b.attempt = await insertRow(client, "payment_attempts", {
    ...validRow.payment_attempts(b),
    status: "APPROVED",
    simulated_decision: "APPROVED",
    sale_id: b.sale,
  });
  b.invoice = await insertRow(client, "invoices", validRow.invoices(b));
  await insertRow(client, "inventory_movements", { ...validRow.inventory_movements(b), supply_seq: 1, quantity: 100, balance_after: 100, type: "INITIAL" });
  b.saleOut = await insertRow(client, "inventory_movements", {
    ...validRow.inventory_movements(b),
    supply_seq: 2,
    type: "SALE_OUT",
    direction: -1,
    quantity: 20,
    balance_after: 80,
    sale_id: b.sale,
    sale_item_id: b.saleItem,
  });
  await insertRow(client, "inventory_movements", {
    ...validRow.inventory_movements(b),
    supply_seq: 3,
    type: "VOID_RETURN",
    direction: 1,
    quantity: 20,
    balance_after: 100,
    sale_id: b.sale,
    reverses_movement_id: b.saleOut,
  });
  return b;
}
