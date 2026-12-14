import { describe, expect, it } from "vitest";
import { canAdvance, nextKitchenStatus } from "@/modules/kitchen/domain/kitchen";

describe("kitchen state machine (D-047)", () => {
  it("moves forward one step at a time and stops at DELIVERED", () => {
    expect(nextKitchenStatus("PREPARING")).toBe("READY");
    expect(nextKitchenStatus("READY")).toBe("DELIVERED");
    expect(nextKitchenStatus("DELIVERED")).toBeNull();
  });

  it("never skips a step or goes back", () => {
    expect(canAdvance("PREPARING", "READY")).toBe(true);
    expect(canAdvance("READY", "DELIVERED")).toBe(true);
    expect(canAdvance("PREPARING", "DELIVERED")).toBe(false);
    expect(canAdvance("READY", "PREPARING")).toBe(false);
    expect(canAdvance("DELIVERED", "READY")).toBe(false);
    expect(canAdvance("READY", "READY")).toBe(false);
  });
});
