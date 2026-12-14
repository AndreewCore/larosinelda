/**
 * Closed value sets stored as TEXT and enforced with CHECK constraints. Kept
 * free of Drizzle imports so domain code can reuse them.
 */
// Roles are owned by the auth domain; the schema reuses them for its CHECK.
export { ROLES } from "../../modules/auth/domain/roles";
export const SUPPLY_UNITS = ["g", "ml", "unit"] as const;
export const MOVEMENT_TYPES = ["INITIAL", "IN", "ADJUST", "SALE_OUT", "VOID_RETURN"] as const;
export const OPERATION_STATES = ["PROCESSING", "COMPLETED", "REJECTED", "FAILED"] as const;
export const PAYMENT_METHODS = ["CASH", "TEST_CARD", "TRANSFER"] as const;
export const PAYMENT_STATUSES = ["PENDING", "APPROVED", "REJECTED", "CHECKOUT_FAILED"] as const;
export const SIMULATED_DECISIONS = ["APPROVED", "DECLINED"] as const;
export const CHECKOUT_FAILURE_CODES = [
  "INSUFFICIENT_STOCK",
  "CATALOG_CHANGED",
  "DB_ERROR",
  "TIME_BUDGET_EXCEEDED",
  "INTERRUPTED",
] as const;
export const TEST_CARD_IDS = ["DEMO_APPROVED", "DEMO_DECLINED_FUNDS", "DEMO_DECLINED_BLOCKED"] as const;
export const DISCOUNT_TYPES = ["NONE", "PERCENT", "AMOUNT"] as const;
export const CUSTOMER_ID_TYPES = ["CEDULA", "RUC"] as const;
export const SALE_STATUSES = ["COMPLETED", "VOIDED"] as const;
/** Kitchen screen states of a sale (D-047), in order; a sale only moves forward. */
export const KITCHEN_STATUSES = ["PREPARING", "READY", "DELIVERED"] as const;
export const INVOICE_STATUSES = ["ISSUED", "VOIDED"] as const;
