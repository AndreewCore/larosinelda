/**
 * Simulated payment strategies (M3, ARCHITECTURE §8, D-013). Pure: each
 * method decides from what the cashier entered. A simulated approval is the
 * simulator's decision, not a charge; nothing here talks to a real gateway.
 */
import { TEST_CARD_IDS } from "@/db/schema/enums";

export type TestCardId = (typeof TEST_CARD_IDS)[number];

/** What the cashier entered for each method (normalised, ARCHITECTURE §7). */
export type PaymentInput =
  | { method: "CASH"; tenderedCents: number }
  | { method: "TEST_CARD"; testCardId: TestCardId }
  | { method: "TRANSFER"; reference: string };

export type PaymentMethod = PaymentInput["method"];

/** Decline reasons of the test cards; never a real issuer code. */
export type DeclineCode = "INSUFFICIENT_FUNDS" | "CARD_BLOCKED";

export type SimulatedDecision =
  | { decision: "APPROVED"; changeCents: number | null }
  | { decision: "DECLINED"; declineCode: DeclineCode };

/** The fictitious cards of the POS selector (T14): no numbers, no last four digits. */
export const TEST_CARDS: Record<TestCardId, { label: string; outcome: "APPROVED" | DeclineCode }> = {
  DEMO_APPROVED: { label: "Tarjeta demo · aprobada", outcome: "APPROVED" },
  DEMO_DECLINED_FUNDS: { label: "Tarjeta demo · fondos insuficientes", outcome: "INSUFFICIENT_FUNDS" },
  DEMO_DECLINED_BLOCKED: { label: "Tarjeta demo · bloqueada", outcome: "CARD_BLOCKED" },
};

/** Transfer reference: 6–20 upper-case letters or digits (already trimmed and upper-cased). */
export const TRANSFER_REFERENCE = /^[A-Z0-9]{6,20}$/;

export class InsufficientCashError extends Error {
  constructor(readonly tenderedCents: number, readonly totalCents: number) {
    super(`Tendered ${tenderedCents} is below the total ${totalCents}`);
    this.name = "InsufficientCashError";
  }
}

export type PaymentStrategy<P extends PaymentInput = PaymentInput> = (payment: P, totalCents: number) => SimulatedDecision;

/** Strategy per method (Strategy pattern, ARCHITECTURE §2): a Record, no factory. */
export const PAYMENT_STRATEGIES: { [M in PaymentMethod]: PaymentStrategy<Extract<PaymentInput, { method: M }>> } = {
  CASH: ({ tenderedCents }, total) => {
    if (tenderedCents < total) throw new InsufficientCashError(tenderedCents, total);
    return { decision: "APPROVED", changeCents: tenderedCents - total };
  },
  TEST_CARD: ({ testCardId }) => {
    const { outcome } = TEST_CARDS[testCardId];
    return outcome === "APPROVED" ? { decision: "APPROVED", changeCents: null } : { decision: "DECLINED", declineCode: outcome };
  },
  TRANSFER: ({ reference }) => {
    if (!TRANSFER_REFERENCE.test(reference)) throw new RangeError(`Invalid transfer reference`);
    return { decision: "APPROVED", changeCents: null };
  },
};

/** Runs the strategy of the payment's method. */
export function simulatePayment(payment: PaymentInput, totalCents: number): SimulatedDecision {
  const strategy = PAYMENT_STRATEGIES[payment.method] as PaymentStrategy;
  return strategy(payment, totalCents);
}

/** Spanish names of the methods, for receipts and the POS. */
export const METHOD_LABEL: Record<PaymentMethod, string> = {
  CASH: "Efectivo",
  TEST_CARD: "Tarjeta de prueba",
  TRANSFER: "Transferencia",
};
