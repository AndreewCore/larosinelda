import { describe, expect, it } from "vitest";
import { UpdateSettingsSchema } from "@/modules/settings/application/settings.dto";
import { DEFAULT_IVA_RATE_BP, formatIvaPercent, isValidIvaRate, parseIvaPercent } from "@/modules/settings/domain/iva";
import { Money } from "@/shared/money";

describe("IVA rules (R5)", () => {
  it("defaults to 15 %", () => {
    expect(DEFAULT_IVA_RATE_BP).toBe(1500);
    expect(Money.fromCents(1000).percent(DEFAULT_IVA_RATE_BP).cents).toBe(150);
  });

  it.each([
    ["15", 1500],
    ["0", 0],
    ["12.5", 1250],
    ["12,5", 1250],
    ["8.25", 825],
    [" 15 % ", 1500],
    ["100", 10_000],
  ])("parses %j as %i bp", (input, bp) => {
    expect(parseIvaPercent(input)).toBe(bp);
  });

  it.each(["", "abc", "-1", "15.255", "100.01", "1e2", "15 %%", "１５"])("rejects %j", (input) => {
    expect(parseIvaPercent(input)).toBeNull();
  });

  it("formats basis points as a short percentage and round-trips", () => {
    expect(formatIvaPercent(1500)).toBe("15");
    expect(formatIvaPercent(1250)).toBe("12.5");
    expect(formatIvaPercent(825)).toBe("8.25");
    expect(formatIvaPercent(0)).toBe("0");
    for (const bp of [0, 1, 99, 1250, 1500, 10_000]) expect(parseIvaPercent(formatIvaPercent(bp))).toBe(bp);
  });

  it("only integers from 0 to 10000 bp are valid", () => {
    expect([0, 1500, 10_000].every(isValidIvaRate)).toBe(true);
    expect([-1, 10_001, 15.5, Number.NaN].some(isValidIvaRate)).toBe(false);
  });

  it("the settings DTO is strict and bounded", () => {
    expect(UpdateSettingsSchema.parse({ ivaRateBp: 1200, expectedVersion: 3 })).toEqual({ ivaRateBp: 1200, expectedVersion: 3 });
    for (const body of [
      { ivaRateBp: 1200 },
      { ivaRateBp: -1, expectedVersion: 1 },
      { ivaRateBp: 10_001, expectedVersion: 1 },
      { ivaRateBp: 12.5, expectedVersion: 1 },
      { ivaRateBp: "1500", expectedVersion: 1 },
      { ivaRateBp: 1500, expectedVersion: 1, version: 2 },
    ]) {
      expect(UpdateSettingsSchema.safeParse(body).success, JSON.stringify(body)).toBe(false);
    }
  });
});
