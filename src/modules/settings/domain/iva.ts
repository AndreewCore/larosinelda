/**
 * IVA rate rules (R5). Rates are integer basis points (1500 = 15 %), the same
 * unit as `settings.iva_rate_bp` and `Money.percent`. Pure.
 */

/** Ecuador's IVA, the value the seed creates. */
export const DEFAULT_IVA_RATE_BP = 1500;
export const MIN_IVA_RATE_BP = 0;
/** 100 %; mirrors the CHECK on settings.iva_rate_bp. */
export const MAX_IVA_RATE_BP = 10_000;

/** Whether `bp` is a storable rate: an integer from 0 to 100 %. */
export function isValidIvaRate(bp: number): boolean {
  return Number.isSafeInteger(bp) && bp >= MIN_IVA_RATE_BP && bp <= MAX_IVA_RATE_BP;
}

/**
 * Parses a percentage typed by a person ("15", "12.5", "12,5", "15 %") into
 * basis points, without floating point. Null if it is not a number with at
 * most two decimals, or is out of range.
 */
export function parseIvaPercent(input: string): number | null {
  const match = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(input.trim().replace(/\s*%$/, ""));
  if (!match) return null;
  const bp = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return isValidIvaRate(bp) ? bp : null;
}

/** "15", "12.5" or "8.25": the percentage without trailing zeros, for inputs and labels. */
export function formatIvaPercent(bp: number): string {
  const units = Math.trunc(bp / 100);
  const fraction = (bp % 100).toString().padStart(2, "0").replace(/0+$/, "");
  return fraction ? `${units}.${fraction}` : `${units}`;
}
