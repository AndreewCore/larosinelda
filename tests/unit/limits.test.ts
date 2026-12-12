import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CHECKOUT_MAX_DURATION_S,
  LEASE_MS,
  LEASE_SAFETY_MARGIN_S,
  PRE_TX_BUDGET_MS,
} from "@/modules/sales/application/limits";

// D-010: a lease must outlive the longest request that could still hold it,
// and the routes must export the same maxDuration the lease was sized for.

const ROUTES = ["../../src/app/api/sales/checkout/route.ts", "../../src/app/api/invoices/[id]/void/route.ts"];

describe("checkout limits (D-010)", () => {
  it("LEASE_MS ≥ (maxDuration + safety margin) · 1000", () => {
    expect(LEASE_MS).toBeGreaterThanOrEqual((CHECKOUT_MAX_DURATION_S + LEASE_SAFETY_MARGIN_S) * 1000);
  });

  it("the pre-transaction budget leaves time for the transaction inside maxDuration", () => {
    expect(PRE_TX_BUDGET_MS).toBeLessThan(CHECKOUT_MAX_DURATION_S * 1000);
  });

  it("maxDuration fits the Vercel Hobby maximum of 300 s (Fluid Compute)", () => {
    expect(CHECKOUT_MAX_DURATION_S).toBeLessThanOrEqual(300);
  });

  it.each(ROUTES)("%s exports maxDuration as the literal constant", async (path) => {
    const source = readFileSync(new URL(path, import.meta.url), "utf8");
    // Next reads route segment config statically: it must be a plain numeric literal.
    expect(source).toMatch(new RegExp(`^export const maxDuration = ${CHECKOUT_MAX_DURATION_S};$`, "m"));
  });
});
