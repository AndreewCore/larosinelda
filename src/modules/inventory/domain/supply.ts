/**
 * Supply (insumo) rules of M5. Pure: no framework, ORM or validation library.
 * Quantities are integers in the supply's base unit (g, ml or unit), as
 * DATA_MODEL fixes, so stock arithmetic never rounds.
 */
import { SUPPLY_UNITS } from "@/db/schema/enums";

export { SUPPLY_UNITS };
export type SupplyUnit = (typeof SUPPLY_UNITS)[number];

/** Largest quantity in one entry, minimum or recipe line: 1,000,000 base units (1 t, 1,000 l), catches typos. */
export const MAX_QUANTITY = 1_000_000;

/** Spanish labels of each base unit, singular and plural. */
export const UNIT_LABEL: Record<SupplyUnit, { short: string; one: string; many: string }> = {
  g: { short: "g", one: "gramo", many: "gramos" },
  ml: { short: "ml", one: "mililitro", many: "mililitros" },
  unit: { short: "u.", one: "unidad", many: "unidades" },
};

/** "1,250 g", "3 u.": a quantity with its unit for lists and history. */
export function formatQuantity(quantity: number, unit: SupplyUnit): string {
  return `${quantity.toLocaleString("en-US")} ${UNIT_LABEL[unit].short}`;
}

/** Editable fields of a supply. The unit is fixed at creation (D-024). */
export type SupplyFields = { name: string; minStock: number; active: boolean };

/**
 * Low stock (M5): the current stock is at or below the minimum. An inactive
 * supply never alerts: it is no longer bought or used.
 */
export function isLowStock(supply: { stockQty: number; minStock: number; active: boolean }): boolean {
  return supply.active && supply.stockQty <= supply.minStock;
}

/**
 * Supplies that need restocking, most urgent first: lowest stock relative to
 * its minimum (an empty supply leads), then by name.
 */
export function lowStockAlerts<T extends { name: string; stockQty: number; minStock: number; active: boolean }>(supplies: readonly T[]): T[] {
  const coverage = (s: T) => (s.minStock === 0 ? (s.stockQty === 0 ? 0 : 1) : s.stockQty / s.minStock);
  return supplies.filter(isLowStock).sort((a, b) => coverage(a) - coverage(b) || a.name.localeCompare(b.name, "es"));
}

/** The subset of `patch` whose values differ from `current`. */
export function changedSupplyFields(current: SupplyFields, patch: Partial<SupplyFields>): Partial<SupplyFields> {
  const changes: Partial<SupplyFields> = {};
  for (const key of Object.keys(patch) as (keyof SupplyFields)[]) {
    if (patch[key] !== undefined && patch[key] !== current[key]) (changes as Record<string, unknown>)[key] = patch[key];
  }
  return changes;
}
