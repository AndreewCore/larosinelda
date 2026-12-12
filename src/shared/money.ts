/**
 * Money as an integer number of cents (USD, the currency of Ecuador). Every
 * operation stays in integer arithmetic; percentages use BigInt so a product
 * such as `cents × basisPoints` never loses precision past 2^53.
 */
export class Money {
  private constructor(readonly cents: number) {}

  static readonly ZERO = new Money(0);

  /** Wraps an integer amount of cents; rejects fractions, NaN and unsafe integers. */
  static fromCents(cents: number): Money {
    if (!Number.isSafeInteger(cents)) {
      throw new RangeError(`Money requires a safe integer of cents, got ${cents}`);
    }
    return new Money(cents);
  }

  /**
   * Parses a decimal string such as `"12"`, `"12.5"` or `"-0.05"` without going
   * through floating point. More than two decimals is an error, not a rounding.
   */
  static parse(input: string): Money {
    const match = /^(-)?(\d+)(?:\.(\d{1,2}))?$/.exec(input.trim());
    if (!match) throw new RangeError(`Invalid money amount: "${input}"`);
    const [, sign, units, fraction = ""] = match;
    const cents = Number(units) * 100 + Number(fraction.padEnd(2, "0"));
    return Money.fromCents(sign ? -cents : cents);
  }

  /** Adds up a list of amounts (zero for an empty list). */
  static sum(amounts: readonly Money[]): Money {
    return amounts.reduce((acc, m) => acc.plus(m), Money.ZERO);
  }

  plus(other: Money): Money {
    return Money.fromCents(this.cents + other.cents);
  }

  minus(other: Money): Money {
    return Money.fromCents(this.cents - other.cents);
  }

  /** Multiplies by an integer quantity (e.g. units of a line). */
  times(quantity: number): Money {
    if (!Number.isSafeInteger(quantity)) {
      throw new RangeError(`Quantity must be an integer, got ${quantity}`);
    }
    return Money.fromCents(this.cents * quantity);
  }

  /**
   * Share of this amount at a rate in basis points (1500 = 15 %), rounded
   * half-up: ties go away from zero, the usual commercial rule for IVA.
   */
  percent(basisPoints: number): Money {
    if (!Number.isSafeInteger(basisPoints) || basisPoints < 0) {
      throw new RangeError(`Basis points must be a non-negative integer, got ${basisPoints}`);
    }
    const product = BigInt(this.cents) * BigInt(basisPoints);
    const magnitude = (abs(product) + HALF_BASIS) / BASIS;
    return Money.fromCents(Number(product < ZERO_BIG ? -magnitude : magnitude));
  }

  isNegative(): boolean {
    return this.cents < 0;
  }

  isZero(): boolean {
    return this.cents === 0;
  }

  equals(other: Money): boolean {
    return this.cents === other.cents;
  }

  /** Negative, zero or positive, as `Array.prototype.sort` expects. */
  compare(other: Money): number {
    return Math.sign(this.cents - other.cents);
  }

  /** Display string such as `$1,234.50` (string arithmetic, no floats). */
  format(): string {
    const absolute = Math.abs(this.cents);
    const units = Math.trunc(absolute / 100)
      .toString()
      .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    const fraction = (absolute % 100).toString().padStart(2, "0");
    return `${this.cents < 0 ? "-" : ""}$${units}.${fraction}`;
  }

  toJSON(): number {
    return this.cents;
  }
}

// BigInt() calls instead of `n` literals: tsconfig targets ES2017 (Next template).
const ZERO_BIG = BigInt(0);
const BASIS = BigInt(10_000);
const HALF_BASIS = BigInt(5_000);

/** Absolute value of a BigInt. */
function abs(n: bigint): bigint {
  return n < ZERO_BIG ? -n : n;
}
