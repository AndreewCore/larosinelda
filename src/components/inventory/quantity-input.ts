/**
 * Whole base units from what was typed ("1500", "1,500", " 80 "), or null if
 * it is not a non-negative integer. Fractions are refused, never rounded: the
 * inventory counts g, ml and units as integers (DATA_MODEL).
 */
export function parseQuantity(input: string): number | null {
  const clean = input.trim().replace(/[,\s]/g, "");
  if (!/^\d{1,9}$/.test(clean)) return null;
  return Number(clean);
}
