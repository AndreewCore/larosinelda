import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  unique,
  type AnySQLiteColumn,
} from "drizzle-orm/sqlite-core";
import { createdAt, DB_NOW_MS, flag, sqlList, updatedAt } from "./_columns";
import { users } from "./access";
import { products } from "./catalog";
import {
  CHECKOUT_FAILURE_CODES,
  CUSTOMER_ID_TYPES,
  DISCOUNT_TYPES,
  INVOICE_STATUSES,
  KITCHEN_STATUSES,
  OPERATION_STATES,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  SALE_STATUSES,
  SIMULATED_DECISIONS,
  TEST_CARD_IDS,
} from "./enums";

/**
 * Idempotent checkout operations with a fencing token (`generation`) and a
 * lease (D-009, D-010). Terminal states persist the response for replays.
 */
export const checkoutOperations = sqliteTable(
  "checkout_operations",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    requestHash: text("request_hash").notNull(),
    cashierId: integer("cashier_id")
      .notNull()
      .references(() => users.id),
    state: text("state", { enum: OPERATION_STATES }).notNull().default("PROCESSING"),
    generation: integer("generation").notNull().default(1),
    leaseExpiresAtMs: integer("lease_expires_at_ms").notNull(),
    resultStatus: integer("result_status"),
    resultBody: text("result_body"),
    saleId: integer("sale_id")
      .unique()
      .references((): AnySQLiteColumn => sales.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("checkout_operations_state_lease_idx").on(t.state, t.leaseExpiresAtMs),
    check("checkout_operations_state_check", sql`${t.state} IN (${sqlList(OPERATION_STATES)})`),
    check(
      "checkout_operations_key_length",
      sql`length(${t.idempotencyKey}) BETWEEN 8 AND 128`,
    ),
    check(
      "checkout_operations_request_hash_hex",
      sql`length(${t.requestHash}) = 64 AND ${t.requestHash} NOT GLOB '*[^0-9a-f]*'`,
    ),
    check("checkout_operations_generation_positive", sql`${t.generation} >= 1`),
    check(
      "checkout_operations_terminal_has_result",
      sql`${t.state} = 'PROCESSING' OR (${t.resultBody} IS NOT NULL AND ${t.resultStatus} IS NOT NULL)`,
    ),
    check(
      "checkout_operations_sale_iff_completed",
      sql`(${t.state} = 'COMPLETED') = (${t.saleId} IS NOT NULL)`,
    ),
  ],
);

/** Fictitious customers identified on an invoice (never real personal data, R7). */
export const customers = sqliteTable(
  "customers",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    idType: text("id_type", { enum: CUSTOMER_ID_TYPES }).notNull(),
    idNumber: text("id_number").notNull(),
    name: text("name").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("customers_id_unique").on(t.idType, t.idNumber),
    check("customers_id_type_check", sql`${t.idType} IN (${sqlList(CUSTOMER_ID_TYPES)})`),
    check(
      "customers_id_number_format",
      sql`${t.idNumber} NOT GLOB '*[^0-9]*' AND ((${t.idType} = 'CEDULA' AND length(${t.idNumber}) = 10) OR (${t.idType} = 'RUC' AND length(${t.idNumber}) = 13))`,
    ),
    check("customers_name_not_blank", sql`length(trim(${t.name})) > 0`),
  ],
);

/** Confirmed sales. Totals and the IVA rate are snapshots taken inside the checkout transaction. */
export const sales = sqliteTable(
  "sales",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    checkoutOperationId: integer("checkout_operation_id")
      .notNull()
      .unique()
      .references((): AnySQLiteColumn => checkoutOperations.id),
    cashierId: integer("cashier_id")
      .notNull()
      .references(() => users.id),
    customerId: integer("customer_id").references(() => customers.id),
    discountType: text("discount_type", { enum: DISCOUNT_TYPES }).notNull().default("NONE"),
    discountValue: integer("discount_value").notNull().default(0),
    subtotalCents: integer("subtotal_cents").notNull(),
    discountCents: integer("discount_cents").notNull(),
    ivaCents: integer("iva_cents").notNull(),
    totalCents: integer("total_cents").notNull(),
    ivaRateBp: integer("iva_rate_bp").notNull(),
    settingsVersion: integer("settings_version").notNull(),
    status: text("status", { enum: SALE_STATUSES }).notNull().default("COMPLETED"),
    voidedAt: integer("voided_at"),
    voidedBy: integer("voided_by").references(() => users.id),
    /**
     * Kitchen screen state (D-047). Defaults to DELIVERED so sales from before
     * 0010 never show in the kitchen; checkout sets PREPARING explicitly.
     */
    kitchenStatus: text("kitchen_status", { enum: KITCHEN_STATUSES }).notNull().default("DELIVERED"),
    createdAt: createdAt(),
  },
  (t) => [
    index("sales_created_at_idx").on(t.createdAt),
    index("sales_cashier_idx").on(t.cashierId),
    index("sales_status_created_idx").on(t.status, t.createdAt),
    check("sales_status_check", sql`${t.status} IN (${sqlList(SALE_STATUSES)})`),
    check("sales_kitchen_status_check", sql`${t.kitchenStatus} IN (${sqlList(KITCHEN_STATUSES)})`),
    check("sales_discount_type_check", sql`${t.discountType} IN (${sqlList(DISCOUNT_TYPES)})`),
    check(
      "sales_discount_value_range",
      sql`(${t.discountType} = 'NONE' AND ${t.discountValue} = 0) OR (${t.discountType} = 'PERCENT' AND ${t.discountValue} BETWEEN 1 AND 10000) OR (${t.discountType} = 'AMOUNT' AND ${t.discountValue} >= 1)`,
    ),
    check(
      "sales_amounts_non_negative",
      sql`${t.subtotalCents} >= 0 AND ${t.discountCents} >= 0 AND ${t.ivaCents} >= 0 AND ${t.totalCents} >= 0`,
    ),
    check("sales_discount_within_subtotal", sql`${t.discountCents} <= ${t.subtotalCents}`),
    check(
      "sales_total_identity",
      sql`${t.totalCents} = ${t.subtotalCents} - ${t.discountCents} + ${t.ivaCents}`,
    ),
    check("sales_iva_rate_range", sql`${t.ivaRateBp} BETWEEN 0 AND 10000`),
    check("sales_settings_version_positive", sql`${t.settingsVersion} >= 1`),
    check(
      "sales_void_fields",
      sql`(${t.status} = 'VOIDED') = (${t.voidedAt} IS NOT NULL AND ${t.voidedBy} IS NOT NULL)`,
    ),
  ],
);

/** Sale lines with frozen product snapshots (T12). Lines are merged per product. */
export const saleItems = sqliteTable(
  "sale_items",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    saleId: integer("sale_id")
      .notNull()
      .references(() => sales.id),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id),
    productName: text("product_name").notNull(),
    categoryName: text("category_name").notNull(),
    productVersion: integer("product_version").notNull(),
    unitPriceCents: integer("unit_price_cents").notNull(),
    quantity: integer("quantity").notNull(),
    lineSubtotalCents: integer("line_subtotal_cents").notNull(),
    lineDiscountCents: integer("line_discount_cents").notNull().default(0),
    lineTotalCents: integer("line_total_cents").notNull(),
  },
  (t) => [
    unique("sale_items_sale_product_unique").on(t.saleId, t.productId),
    index("sale_items_product_idx").on(t.productId),
    check("sale_items_quantity_range", sql`${t.quantity} BETWEEN 1 AND 99`),
    check("sale_items_unit_price_non_negative", sql`${t.unitPriceCents} >= 0`),
    check("sale_items_product_version_positive", sql`${t.productVersion} >= 1`),
    check(
      "sale_items_subtotal_identity",
      sql`${t.lineSubtotalCents} = ${t.unitPriceCents} * ${t.quantity}`,
    ),
    check(
      "sale_items_discount_range",
      sql`${t.lineDiscountCents} >= 0 AND ${t.lineDiscountCents} <= ${t.lineSubtotalCents}`,
    ),
    check(
      "sale_items_total_identity",
      sql`${t.lineTotalCents} = ${t.lineSubtotalCents} - ${t.lineDiscountCents}`,
    ),
  ],
);

/**
 * Every simulated payment attempt, approved or not (M3, T4). An approval is a
 * simulator decision, not a charge (D-013); only test-card ids are stored.
 */
export const paymentAttempts = sqliteTable(
  "payment_attempts",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    operationId: integer("operation_id")
      .notNull()
      .references(() => checkoutOperations.id),
    operationGeneration: integer("operation_generation").notNull(),
    method: text("method", { enum: PAYMENT_METHODS }).notNull(),
    amountCents: integer("amount_cents").notNull(),
    simulatedDecision: text("simulated_decision", { enum: SIMULATED_DECISIONS }),
    declineCode: text("decline_code"),
    status: text("status", { enum: PAYMENT_STATUSES }).notNull().default("PENDING"),
    failureCode: text("failure_code", { enum: CHECKOUT_FAILURE_CODES }),
    saleId: integer("sale_id")
      .unique()
      .references(() => sales.id),
    tenderedCents: integer("tendered_cents"),
    changeCents: integer("change_cents"),
    testCardId: text("test_card_id", { enum: TEST_CARD_IDS }),
    transferReference: text("transfer_reference"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("payment_attempts_operation_idx").on(t.operationId),
    index("payment_attempts_status_idx").on(t.status),
    check("payment_attempts_method_check", sql`${t.method} IN (${sqlList(PAYMENT_METHODS)})`),
    check("payment_attempts_status_check", sql`${t.status} IN (${sqlList(PAYMENT_STATUSES)})`),
    check(
      "payment_attempts_decision_check",
      sql`${t.simulatedDecision} IS NULL OR ${t.simulatedDecision} IN (${sqlList(SIMULATED_DECISIONS)})`,
    ),
    check(
      "payment_attempts_failure_code_check",
      sql`${t.failureCode} IS NULL OR ${t.failureCode} IN (${sqlList(CHECKOUT_FAILURE_CODES)})`,
    ),
    check(
      "payment_attempts_test_card_check",
      sql`${t.testCardId} IS NULL OR ${t.testCardId} IN (${sqlList(TEST_CARD_IDS)})`,
    ),
    check("payment_attempts_generation_positive", sql`${t.operationGeneration} >= 1`),
    check("payment_attempts_amount_non_negative", sql`${t.amountCents} >= 0`),
    check(
      "payment_attempts_approved_has_sale",
      sql`${t.status} <> 'APPROVED' OR (${t.saleId} IS NOT NULL AND ${t.simulatedDecision} = 'APPROVED')`,
    ),
    check("payment_attempts_sale_only_if_approved", sql`${t.saleId} IS NULL OR ${t.status} = 'APPROVED'`),
    check(
      "payment_attempts_rejected_is_declined",
      sql`${t.status} <> 'REJECTED' OR ${t.simulatedDecision} = 'DECLINED'`,
    ),
    check(
      "payment_attempts_failure_iff_checkout_failed",
      sql`(${t.status} = 'CHECKOUT_FAILED') = (${t.failureCode} IS NOT NULL)`,
    ),
    check(
      "payment_attempts_test_card_iff_method",
      sql`(${t.method} = 'TEST_CARD') = (${t.testCardId} IS NOT NULL)`,
    ),
    check(
      "payment_attempts_transfer_iff_method",
      sql`(${t.method} = 'TRANSFER') = (${t.transferReference} IS NOT NULL)`,
    ),
    check(
      "payment_attempts_cash_fields",
      sql`(${t.method} = 'CASH') = (${t.tenderedCents} IS NOT NULL AND ${t.changeCents} IS NOT NULL)`,
    ),
    check(
      "payment_attempts_cash_change_identity",
      sql`${t.method} <> 'CASH' OR (${t.tenderedCents} >= ${t.amountCents} AND ${t.changeCents} = ${t.tenderedCents} - ${t.amountCents})`,
    ),
  ],
);

/** Internal invoices (not SRI). Customer and totals are frozen snapshots (T12). */
export const invoices = sqliteTable(
  "invoices",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    number: text("number").notNull().unique(),
    sequenceValue: integer("sequence_value").notNull().unique(),
    saleId: integer("sale_id")
      .notNull()
      .unique()
      .references(() => sales.id),
    isFinalConsumer: flag("is_final_consumer"),
    customerIdType: text("customer_id_type", { enum: CUSTOMER_ID_TYPES }),
    customerIdNumber: text("customer_id_number"),
    customerName: text("customer_name").notNull(),
    subtotalCents: integer("subtotal_cents").notNull(),
    discountCents: integer("discount_cents").notNull(),
    ivaCents: integer("iva_cents").notNull(),
    totalCents: integer("total_cents").notNull(),
    ivaRateBp: integer("iva_rate_bp").notNull(),
    paymentMethod: text("payment_method", { enum: PAYMENT_METHODS }).notNull(),
    status: text("status", { enum: INVOICE_STATUSES }).notNull().default("ISSUED"),
    voidReason: text("void_reason"),
    voidedAt: integer("voided_at"),
    voidedBy: integer("voided_by").references(() => users.id),
    issuedAt: integer("issued_at").notNull().default(DB_NOW_MS),
  },
  (t) => [
    index("invoices_issued_at_idx").on(t.issuedAt),
    check("invoices_status_check", sql`${t.status} IN (${sqlList(INVOICE_STATUSES)})`),
    check("invoices_payment_method_check", sql`${t.paymentMethod} IN (${sqlList(PAYMENT_METHODS)})`),
    check("invoices_number_format", sql`${t.number} GLOB '[0-9][0-9][0-9]-[0-9][0-9][0-9]-[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]'`),
    check("invoices_sequence_positive", sql`${t.sequenceValue} >= 1`),
    check("invoices_final_consumer_bool", sql`${t.isFinalConsumer} IN (0, 1)`),
    check(
      "invoices_customer_snapshot",
      sql`(${t.isFinalConsumer} = 1 AND ${t.customerIdType} IS NULL AND ${t.customerIdNumber} IS NULL) OR (${t.isFinalConsumer} = 0 AND ${t.customerIdType} IN (${sqlList(CUSTOMER_ID_TYPES)}) AND ${t.customerIdNumber} IS NOT NULL)`,
    ),
    check(
      "invoices_amounts_non_negative",
      sql`${t.subtotalCents} >= 0 AND ${t.discountCents} >= 0 AND ${t.ivaCents} >= 0 AND ${t.totalCents} >= 0`,
    ),
    check(
      "invoices_total_identity",
      sql`${t.totalCents} = ${t.subtotalCents} - ${t.discountCents} + ${t.ivaCents}`,
    ),
    check("invoices_iva_rate_range", sql`${t.ivaRateBp} BETWEEN 0 AND 10000`),
    check(
      "invoices_void_requires_reason",
      sql`${t.status} <> 'VOIDED' OR (${t.voidReason} IS NOT NULL AND length(trim(${t.voidReason})) > 0 AND ${t.voidedAt} IS NOT NULL AND ${t.voidedBy} IS NOT NULL)`,
    ),
    check(
      "invoices_issued_has_no_void_fields",
      sql`${t.status} = 'VOIDED' OR (${t.voidReason} IS NULL AND ${t.voidedAt} IS NULL AND ${t.voidedBy} IS NULL)`,
    ),
  ],
);

/** Single-row invoice counter (`UPDATE … RETURNING last_value` inside the checkout transaction). */
export const invoiceSequence = sqliteTable(
  "invoice_sequence",
  {
    id: integer("id").primaryKey(),
    establishment: text("establishment").notNull().default("001"),
    emissionPoint: text("emission_point").notNull().default("001"),
    lastValue: integer("last_value").notNull().default(0),
  },
  (t) => [
    check("invoice_sequence_single_row", sql`${t.id} = 1`),
    check("invoice_sequence_establishment_format", sql`${t.establishment} GLOB '[0-9][0-9][0-9]'`),
    check("invoice_sequence_emission_point_format", sql`${t.emissionPoint} GLOB '[0-9][0-9][0-9]'`),
    check("invoice_sequence_last_value_range", sql`${t.lastValue} BETWEEN 0 AND 999999999`),
  ],
);
