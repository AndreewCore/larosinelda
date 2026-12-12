import { describe, expect, it } from "vitest";
import { andThen, err, map, ok, unwrap, type Result } from "@/shared/result";

/** Parses an integer, failing with a message instead of throwing. */
const parseInteger = (s: string): Result<number, string> =>
  /^-?\d+$/.test(s) ? ok(Number(s)) : err(`not an integer: ${s}`);

describe("Result", () => {
  it("discriminates success and failure", () => {
    const good = parseInteger("42");
    const bad = parseInteger("x");
    expect(good).toEqual({ ok: true, value: 42 });
    expect(bad).toEqual({ ok: false, error: "not an integer: x" });
  });

  it("map transforms only successes", () => {
    expect(map(parseInteger("2"), (n) => n * 10)).toEqual(ok(20));
    expect(map(parseInteger("x"), (n) => n * 10)).toEqual(err("not an integer: x"));
  });

  it("andThen chains and short-circuits on the first failure", () => {
    const positive = (n: number): Result<number, string> => (n > 0 ? ok(n) : err("not positive"));
    expect(andThen(parseInteger("3"), positive)).toEqual(ok(3));
    expect(andThen(parseInteger("-3"), positive)).toEqual(err("not positive"));
    expect(andThen(parseInteger("x"), positive)).toEqual(err("not an integer: x"));
  });

  it("unwrap returns the value or throws the error", () => {
    expect(unwrap(ok("v"))).toBe("v");
    const failure = new Error("boom");
    expect(() => unwrap(err(failure))).toThrow(failure);
  });
});
