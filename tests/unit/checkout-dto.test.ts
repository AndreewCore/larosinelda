import { describe, expect, it } from "vitest";
import { checkoutRequestSchema, idempotencyKeySchema } from "@/modules/sales/application/checkout.dto";

const ok = { lines: [{ productId: 1, quantity: 1 }], payment: { method: "CASH", tenderedCents: 500 }, expectedTotalCents: 500 };

describe("checkout request schema (strict, ARCHITECTURE §7)", () => {
  it("accepts each payment method with only its own fields", () => {
    expect(checkoutRequestSchema.safeParse(ok).success).toBe(true);
    expect(checkoutRequestSchema.safeParse({ ...ok, payment: { method: "TEST_CARD", testCardId: "DEMO_APPROVED" } }).success).toBe(true);
    expect(checkoutRequestSchema.safeParse({ ...ok, payment: { method: "TRANSFER", reference: "abc123" } }).success).toBe(true);
  });

  it("rejects fields foreign to the method, card numbers, unknown cards and short references", () => {
    expect(checkoutRequestSchema.safeParse({ ...ok, payment: { method: "CASH", tenderedCents: 500, testCardId: "DEMO_APPROVED" } }).success).toBe(false);
    expect(checkoutRequestSchema.safeParse({ ...ok, payment: { method: "TEST_CARD", testCardId: "DEMO_APPROVED", cardNumber: "4111111111111111" } }).success).toBe(false);
    expect(checkoutRequestSchema.safeParse({ ...ok, payment: { method: "TEST_CARD", testCardId: "VISA" } }).success).toBe(false);
    expect(checkoutRequestSchema.safeParse({ ...ok, payment: { method: "TRANSFER", reference: "ab1" } }).success).toBe(false);
  });

  it("cash must cover the expected total; quantities 1–99; at most 30 distinct products; cédula 10 / RUC 13 digits", () => {
    expect(checkoutRequestSchema.safeParse({ ...ok, payment: { method: "CASH", tenderedCents: 499 } }).success).toBe(false);
    expect(checkoutRequestSchema.safeParse({ ...ok, lines: [{ productId: 1, quantity: 100 }] }).success).toBe(false);
    expect(checkoutRequestSchema.safeParse({ ...ok, lines: [] }).success).toBe(false);
    const many = Array.from({ length: 31 }, (_, i) => ({ productId: i + 1, quantity: 1 }));
    expect(checkoutRequestSchema.safeParse({ ...ok, lines: many }).success).toBe(false);
    expect(checkoutRequestSchema.safeParse({ ...ok, customer: { type: "IDENTIFIED", idType: "CEDULA", idNumber: "1712345678", name: "Ana" } }).success).toBe(true);
    expect(checkoutRequestSchema.safeParse({ ...ok, customer: { type: "IDENTIFIED", idType: "RUC", idNumber: "1712345678", name: "Ana" } }).success).toBe(false);
  });

  it("Idempotency-Key: 8–128 visible characters", () => {
    expect(idempotencyKeySchema.safeParse("a".repeat(8)).success).toBe(true);
    expect(idempotencyKeySchema.safeParse("short").success).toBe(false);
    expect(idempotencyKeySchema.safeParse(undefined).success).toBe(false);
    expect(idempotencyKeySchema.safeParse("a b c d e f").success).toBe(false);
  });
});
