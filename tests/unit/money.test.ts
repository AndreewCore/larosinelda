import { describe, expect, it } from "vitest";
import { Money } from "@/shared/money";

const c = Money.fromCents;

describe("Money", () => {
  it("only accepts safe integer cents", () => {
    expect(c(150).cents).toBe(150);
    for (const bad of [1.5, Number.NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => c(bad)).toThrow(RangeError);
    }
  });

  it("parses decimal strings without floating point", () => {
    expect(Money.parse("0.1").cents).toBe(10);
    expect(Money.parse("0.07").cents).toBe(7);
    expect(Money.parse("12").cents).toBe(1200);
    expect(Money.parse(" 1234.56 ").cents).toBe(123456);
    expect(Money.parse("-0.05").cents).toBe(-5);
    for (const bad of ["", "1.234", "1,5", "abc", "1e3", ".5"]) {
      expect(() => Money.parse(bad)).toThrow(RangeError);
    }
  });

  it("adds without the 0.1 + 0.2 float error", () => {
    expect(Money.parse("0.1").plus(Money.parse("0.2")).cents).toBe(30);
    expect(Money.sum([c(10), c(20), c(30)]).cents).toBe(60);
    expect(Money.sum([]).cents).toBe(0);
  });

  it("subtracts and multiplies by integer quantities", () => {
    expect(c(500).minus(c(125)).cents).toBe(375);
    expect(c(125).times(3).cents).toBe(375);
    expect(() => c(125).times(1.5)).toThrow(RangeError);
  });

  it("rounds percentages half-up at the cent", () => {
    // 15 % of 0.10 = 1.5 ¢ → 2 ¢; of 0.03 = 0.45 ¢ → 0 ¢; of 0.07 = 1.05 ¢ → 1 ¢
    expect(c(10).percent(1500).cents).toBe(2);
    expect(c(3).percent(1500).cents).toBe(0);
    expect(c(7).percent(1500).cents).toBe(1);
    expect(c(1).percent(5000).cents).toBe(1); // exactly 0.5 ¢ goes up
    expect(c(9999).percent(1500).cents).toBe(1500); // 1499.85 → 1500
    expect(c(2000).percent(0).cents).toBe(0);
    expect(c(2000).percent(1200).cents).toBe(240);
  });

  it("rounds negative ties away from zero (symmetric half-up)", () => {
    expect(c(-1).percent(5000).cents).toBe(-1);
    expect(c(-10).percent(1500).cents).toBe(-2);
  });

  it("keeps precision when cents × basis points exceeds 2^53", () => {
    const big = c(900_000_000_000_001); // ≈ 9e14 cents
    expect(big.percent(10_000).cents).toBe(900_000_000_000_001);
  });

  it("rejects invalid rates", () => {
    expect(() => c(100).percent(-1)).toThrow(RangeError);
    expect(() => c(100).percent(12.5)).toThrow(RangeError);
  });

  it("compares and formats", () => {
    expect(c(1).compare(c(2))).toBe(-1);
    expect(c(2).equals(c(2))).toBe(true);
    expect(c(0).isZero()).toBe(true);
    expect(c(-1).isNegative()).toBe(true);
    expect(c(123456).format()).toBe("$1,234.56");
    expect(c(5).format()).toBe("$0.05");
    expect(c(-5).format()).toBe("-$0.05");
    expect(JSON.stringify({ total: c(150) })).toBe('{"total":150}');
  });
});
