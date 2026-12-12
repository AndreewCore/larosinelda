import { describe, expect, it } from "vitest";
import { formatInvoiceNumber } from "@/modules/sales/domain/invoice-number";
import { canonicalJson, checkoutFingerprint, normalizeCheckout, OrderLineError, type CheckoutRequest } from "@/modules/sales/domain/normalize";
import { InsufficientCashError, simulatePayment, TEST_CARDS } from "@/modules/sales/domain/payment";
import { allocate, DiscountTooLargeError, quoteOrder } from "@/modules/sales/domain/pricing";
import { assertTransition, ATTEMPT_TRANSITIONS, isTerminal, OPERATION_TRANSITIONS } from "@/modules/sales/domain/state-machines";
import { CheckoutService } from "@/modules/sales/application/checkout-service";

const line = (productId: number, unitPriceCents: number, quantity: number) => ({ productId, unitPriceCents, quantity });

describe("quoteOrder: totals to the cent (M2)", () => {
  it("subtotal, IVA 15 % and total without discount", () => {
    const q = quoteOrder([line(1, 350, 2), line(2, 125, 1)], { type: "NONE" }, 1500);
    expect(q).toMatchObject({ subtotalCents: 825, discountCents: 0, taxableCents: 825, ivaCents: 124, totalCents: 949 });
    // 825 × 0.15 = 123.75 → 124 (half-up)
  });

  it("rounds IVA half-up once on the discounted subtotal, never per line", () => {
    const q = quoteOrder([line(1, 10, 1), line(2, 10, 1), line(3, 10, 1)], { type: "NONE" }, 1500);
    expect(q.ivaCents).toBe(5); // 30 × 0.15 = 4.5 → 5; per line it would be 2+2+2 = 6
    expect(quoteOrder([line(1, 3, 1)], { type: "NONE" }, 1500).ivaCents).toBe(0); // 0.45 → 0
    expect(quoteOrder([line(1, 10, 1)], { type: "NONE" }, 1500).ivaCents).toBe(2); // 1.5 → 2
  });

  it("percentage discount rounds half-up and IVA applies after it", () => {
    const q = quoteOrder([line(1, 333, 1)], { type: "PERCENT", bp: 1000 }, 1500);
    expect(q).toMatchObject({ subtotalCents: 333, discountCents: 33, taxableCents: 300, ivaCents: 45, totalCents: 345 });
    expect(quoteOrder([line(1, 5, 1)], { type: "PERCENT", bp: 1000 }, 0).discountCents).toBe(1); // 0.5 → 1
  });

  it("amount discount; 100 % leaves a zero total; above the subtotal is refused", () => {
    expect(quoteOrder([line(1, 500, 2)], { type: "AMOUNT", cents: 150 }, 1500)).toMatchObject({ discountCents: 150, ivaCents: 128, totalCents: 978 });
    expect(quoteOrder([line(1, 500, 1)], { type: "PERCENT", bp: 10_000 }, 1500).totalCents).toBe(0);
    expect(() => quoteOrder([line(1, 500, 1)], { type: "AMOUNT", cents: 501 }, 1500)).toThrow(DiscountTooLargeError);
  });

  it("spreads the discount over the lines so every line and the sale add up (sale_items CHECKs)", () => {
    const q = quoteOrder([line(1, 199, 3), line(2, 250, 1), line(3, 1, 1)], { type: "AMOUNT", cents: 101 }, 1500);
    expect(q.lines.reduce((a, l) => a + l.lineDiscountCents, 0)).toBe(101);
    for (const l of q.lines) {
      expect(l.lineSubtotalCents).toBe(l.unitPriceCents * l.quantity);
      expect(l.lineDiscountCents).toBeLessThanOrEqual(l.lineSubtotalCents);
      expect(l.lineTotalCents).toBe(l.lineSubtotalCents - l.lineDiscountCents);
    }
    expect(q.totalCents).toBe(q.subtotalCents - q.discountCents + q.ivaCents);
  });

  it("allocate: exact, proportional, deterministic ties", () => {
    expect(allocate(10, [1, 1, 1])).toEqual([4, 3, 3]);
    expect(allocate(0, [5, 5])).toEqual([0, 0]);
    expect(allocate(7, [0, 0])).toEqual([0, 0]);
    expect(allocate(100, [600, 300, 100])).toEqual([60, 30, 10]);
  });
});

describe("simulated payments (M3, T13, T14)", () => {
  it("cash: change = tendered − total; exact cash is zero change; short cash is refused", () => {
    expect(simulatePayment({ method: "CASH", tenderedCents: 2000 }, 1549)).toEqual({ decision: "APPROVED", changeCents: 451 });
    expect(simulatePayment({ method: "CASH", tenderedCents: 1549 }, 1549)).toEqual({ decision: "APPROVED", changeCents: 0 });
    expect(() => simulatePayment({ method: "CASH", tenderedCents: 1548 }, 1549)).toThrow(InsufficientCashError);
  });

  it("test card: the selected fictitious card decides; no number or last digits anywhere", () => {
    expect(simulatePayment({ method: "TEST_CARD", testCardId: "DEMO_APPROVED" }, 100)).toEqual({ decision: "APPROVED", changeCents: null });
    expect(simulatePayment({ method: "TEST_CARD", testCardId: "DEMO_DECLINED_FUNDS" }, 100)).toEqual({ decision: "DECLINED", declineCode: "INSUFFICIENT_FUNDS" });
    expect(simulatePayment({ method: "TEST_CARD", testCardId: "DEMO_DECLINED_BLOCKED" }, 100)).toEqual({ decision: "DECLINED", declineCode: "CARD_BLOCKED" });
    for (const card of Object.values(TEST_CARDS)) expect(card.label).not.toMatch(/\d{4}/);
  });

  it("transfer: approved with a valid reference, refused otherwise", () => {
    expect(simulatePayment({ method: "TRANSFER", reference: "ABC123" }, 100).decision).toBe("APPROVED");
    expect(() => simulatePayment({ method: "TRANSFER", reference: "ab-1" }, 100)).toThrow(RangeError);
  });
});

describe("normalisation and request hash (T6, ARCHITECTURE §7)", () => {
  const base: CheckoutRequest = { lines: [{ productId: 2, quantity: 1 }], payment: { method: "CASH", tenderedCents: 1000 }, expectedTotalCents: 500 };

  it("merges repeated products, sorts by id, canonicalises discount, customer and transfer reference", () => {
    const n = normalizeCheckout(
      {
        lines: [{ productId: 3, quantity: 1 }, { productId: 1, quantity: 2 }, { productId: 3, quantity: 4 }],
        discount: { type: "PERCENT", bp: 0 },
        customer: { type: "IDENTIFIED", idType: "CEDULA", idNumber: "17-1234 5678", name: "  Ana   María  " },
        payment: { method: "TRANSFER", reference: " abc 123 " },
        expectedTotalCents: 1,
      },
      7,
    );
    expect(n.lines).toEqual([{ productId: 1, quantity: 2 }, { productId: 3, quantity: 5 }]);
    expect(n.discount).toEqual({ type: "NONE" });
    expect(n.customer).toEqual({ type: "IDENTIFIED", idType: "CEDULA", idNumber: "1712345678", name: "Ana María" });
    expect(n.payment).toEqual({ method: "TRANSFER", reference: "ABC123" });
    expect(n.cashierId).toBe(7);
  });

  it("merged quantity above 99 is refused", () => {
    expect(() => normalizeCheckout({ ...base, lines: [{ productId: 1, quantity: 60 }, { productId: 1, quantity: 40 }] }, 1)).toThrow(OrderLineError);
  });

  it("same sale → same hash regardless of order or spelling; a different sale or cashier → different hash", () => {
    const h = (r: CheckoutRequest, cashier = 1) => CheckoutService.requestHash(normalizeCheckout(r, cashier));
    const a = h({ ...base, lines: [{ productId: 1, quantity: 1 }, { productId: 2, quantity: 1 }], discount: { type: "NONE" } });
    const b = h({ ...base, lines: [{ productId: 2, quantity: 1 }, { productId: 1, quantity: 1 }] });
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(h({ ...base, lines: [{ productId: 2, quantity: 2 }, { productId: 1, quantity: 1 }] })).not.toBe(a);
    expect(h({ ...base, lines: [{ productId: 1, quantity: 1 }, { productId: 2, quantity: 1 }] }, 2)).not.toBe(a);
  });

  it("canonical JSON sorts keys recursively and refuses floats and undefined", () => {
    expect(canonicalJson({ b: 1, a: { d: [2, 1], c: "x" } })).toBe('{"a":{"c":"x","d":[2,1]},"b":1}');
    expect(() => canonicalJson({ a: 1.5 })).toThrow(TypeError);
    expect(() => canonicalJson({ a: undefined })).toThrow(TypeError);
    expect(checkoutFingerprint(normalizeCheckout(base, 1)).startsWith("checkout:v1|")).toBe(true);
  });
});

describe("invoice numbers and state machines", () => {
  it("formats NNN-NNN-NNNNNNNNN and refuses out-of-range values", () => {
    expect(formatInvoiceNumber("001", "002", 42)).toBe("001-002-000000042");
    expect(() => formatInvoiceNumber("001", "001", 0)).toThrow(RangeError);
    expect(() => formatInvoiceNumber("001", "001", 1_000_000_000)).toThrow(RangeError);
    expect(() => formatInvoiceNumber("1", "001", 1)).toThrow(RangeError);
  });

  it("PENDING ends once; terminal states never move (T4)", () => {
    expect(() => assertTransition("attempt", ATTEMPT_TRANSITIONS, "PENDING", "APPROVED")).not.toThrow();
    expect(() => assertTransition("attempt", ATTEMPT_TRANSITIONS, "REJECTED", "APPROVED")).toThrow();
    expect(() => assertTransition("operation", OPERATION_TRANSITIONS, "COMPLETED", "FAILED")).toThrow();
    expect(isTerminal("PROCESSING")).toBe(false);
    expect(isTerminal("REJECTED")).toBe(true);
  });
});
