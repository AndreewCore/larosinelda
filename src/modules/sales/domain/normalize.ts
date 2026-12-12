/**
 * Normalisation of a checkout request for idempotency (ARCHITECTURE §7, T6).
 * Two requests that mean the same sale normalise to the same value and so to
 * the same fingerprint; any difference that changes the sale changes it.
 * Pure: hashing the fingerprint (SHA-256) happens in the application layer.
 */
import type { Discount } from "./pricing";
import type { PaymentInput } from "./payment";

/** Most units of one product in an order (mirrors the CHECK on sale_items.quantity). */
export const MAX_LINE_QUANTITY = 99;

export type CustomerInput = { type: "FINAL_CONSUMER" } | { type: "IDENTIFIED"; idType: "CEDULA" | "RUC"; idNumber: string; name: string };

/** What arrives after Zod (strict shape, types checked), before normalisation. */
export type CheckoutRequest = {
  lines: { productId: number; quantity: number }[];
  discount?: { type: "NONE" } | { type: "PERCENT"; bp: number } | { type: "AMOUNT"; cents: number };
  customer?: CustomerInput;
  payment: PaymentInput;
  expectedTotalCents: number;
};

/** The request as executed: merged lines in productId order and canonical values. */
export type NormalizedCheckout = {
  lines: { productId: number; quantity: number }[];
  discount: Discount;
  customer: CustomerInput;
  payment: PaymentInput;
  expectedTotalCents: number;
  /** From the session, never from the body. */
  cashierId: number;
};

export class OrderLineError extends Error {
  constructor(
    readonly productId: number,
    readonly quantity: number,
  ) {
    super(`Product ${productId}: merged quantity ${quantity} exceeds ${MAX_LINE_QUANTITY}`);
    this.name = "OrderLineError";
  }
}

/** Display text as stored: NFC, trimmed, inner whitespace collapsed (case kept). */
const cleanName = (text: string) => text.normalize("NFC").trim().replace(/\s+/g, " ");

/** Merges repeated products (sum ≤ 99), sorts by productId, canonicalises discount, customer and payment. */
export function normalizeCheckout(request: CheckoutRequest, cashierId: number): NormalizedCheckout {
  const merged = new Map<number, number>();
  for (const { productId, quantity } of request.lines) merged.set(productId, (merged.get(productId) ?? 0) + quantity);
  const lines = [...merged]
    .map(([productId, quantity]) => {
      if (quantity > MAX_LINE_QUANTITY) throw new OrderLineError(productId, quantity);
      return { productId, quantity };
    })
    .sort((a, b) => a.productId - b.productId);

  const d = request.discount;
  const discount: Discount =
    !d || d.type === "NONE" || (d.type === "PERCENT" && d.bp === 0) || (d.type === "AMOUNT" && d.cents === 0)
      ? { type: "NONE" }
      : d.type === "PERCENT"
        ? { type: "PERCENT", bp: d.bp }
        : { type: "AMOUNT", cents: d.cents };

  const c = request.customer;
  const customer: CustomerInput =
    !c || c.type === "FINAL_CONSUMER"
      ? { type: "FINAL_CONSUMER" }
      : { type: "IDENTIFIED", idType: c.idType, idNumber: c.idNumber.replace(/\D/g, ""), name: cleanName(c.name) };

  const p = request.payment;
  const payment: PaymentInput =
    p.method === "CASH"
      ? { method: "CASH", tenderedCents: p.tenderedCents }
      : p.method === "TEST_CARD"
        ? { method: "TEST_CARD", testCardId: p.testCardId }
        : { method: "TRANSFER", reference: p.reference.trim().toUpperCase().replace(/\s+/g, "") };

  return { lines, discount, customer, payment, expectedTotalCents: request.expectedTotalCents, cashierId };
}

/**
 * JSON with keys sorted recursively. Only strings, integers, booleans, null,
 * arrays and plain objects are allowed: a float or undefined in the request
 * would make two equal sales hash differently, so it is a bug, not data.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value === "boolean" || typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new TypeError(`Only safe integers are allowed, got ${value}`);
    return String(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries
      .map(([k, v]) => {
        if (v === undefined) throw new TypeError(`Undefined value at "${k}"`);
        return `${JSON.stringify(k)}:${canonicalJson(v)}`;
      })
      .join(",")}}`;
  }
  throw new TypeError(`Unsupported value of type ${typeof value}`);
}

/** The string whose SHA-256 identifies the request (versioned, so the format can evolve). */
export function checkoutFingerprint(normalized: NormalizedCheckout): string {
  return `checkout:v1|${canonicalJson(normalized)}`;
}
