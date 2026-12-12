import { describe, expect, it } from "vitest";
import { CATALOG_SEED } from "@/db/seed-catalog";
import { RECIPE_SEED, SUPPLY_SEED } from "@/db/seed-inventory";
import { lowStockAlerts, MAX_QUANTITY } from "@/modules/inventory/domain/supply";

// The demo inventory must stay coherent with the 37 seeded products (R9, D-024).

const productKeys = CATALOG_SEED.flatMap((c) => c.products.map((p) => `${c.slug}/${p.name}`));
const supplyNames = new Set(SUPPLY_SEED.map((s) => s.name));
const isQuantity = (n: number, min: number) => Number.isSafeInteger(n) && n >= min && n <= MAX_QUANTITY;

describe("demo supplies and recipes", () => {
  it("every one of the 37 products has a recipe, and every recipe names a seeded product", () => {
    expect(productKeys).toHaveLength(37);
    expect(Object.keys(RECIPE_SEED).sort()).toEqual([...productKeys].sort());
  });

  it("recipes use only seeded supplies, once each, with positive integer quantities", () => {
    for (const [key, lines] of Object.entries(RECIPE_SEED)) {
      expect(lines.length, key).toBeGreaterThan(0);
      expect(new Set(lines.map(([name]) => name)).size, key).toBe(lines.length);
      for (const [name, quantity] of lines) {
        expect(supplyNames.has(name), `${key} → ${name}`).toBe(true);
        expect(isQuantity(quantity, 1), `${key} → ${name}`).toBe(true);
      }
    }
  });

  it("supplies have unique names, integer stock and minimum, and each is used by some recipe", () => {
    expect(supplyNames.size).toBe(SUPPLY_SEED.length);
    const used = new Set(Object.values(RECIPE_SEED).flatMap((lines) => lines.map(([name]) => name)));
    for (const s of SUPPLY_SEED) {
      expect(isQuantity(s.stock, 0) && isQuantity(s.minStock, 0), s.name).toBe(true);
      expect(used.has(s.name), `${s.name} is never used`).toBe(true);
    }
  });

  it("opens with exactly one low-stock alert to show in the panel", () => {
    expect(lowStockAlerts(SUPPLY_SEED.map((s) => ({ ...s, stockQty: s.stock, active: true }))).map((s) => s.name)).toEqual(["Canasta de waffle"]);
  });

  it("the opening stock can serve every product at least once", () => {
    const stock = new Map(SUPPLY_SEED.map((s) => [s.name, s.stock]));
    for (const [key, lines] of Object.entries(RECIPE_SEED)) {
      for (const [name, quantity] of lines) expect(stock.get(name)!, `${key} → ${name}`).toBeGreaterThanOrEqual(quantity);
    }
  });
});
