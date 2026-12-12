import { describe, expect, it } from "vitest";
import {
  CreateSupplySchema,
  MovementLimitSchema,
  RecipeSchema,
  StockEntrySchema,
  UpdateSupplySchema,
} from "@/modules/inventory/application/inventory.dto";
import { explodeRecipe, findShortages, InvalidQuantityError, planRecipeConsumption } from "@/modules/inventory/domain/stock";
import { changedSupplyFields, formatQuantity, isLowStock, lowStockAlerts, MAX_QUANTITY } from "@/modules/inventory/domain/supply";

const supply = (name: string, stockQty: number, minStock: number, active = true) => ({ name, stockQty, minStock, active });

describe("low stock (M5: current ≤ minimum)", () => {
  it.each([
    [100, 50, false],
    [51, 50, false],
    [50, 50, true],
    [49, 50, true],
    [0, 50, true],
    [0, 0, true],
    [1, 0, false],
  ])("stock %i with minimum %i → low = %s", (stockQty, minStock, low) => {
    expect(isLowStock({ stockQty, minStock, active: true })).toBe(low);
  });

  it("an inactive supply never alerts, however empty", () => {
    expect(isLowStock({ stockQty: 0, minStock: 100, active: false })).toBe(false);
  });

  it("lists only low active supplies, emptiest relative to its minimum first, then by name", () => {
    const list = [
      supply("Leche", 900, 1000),
      supply("Hielo", 5000, 1000),
      supply("Conos", 0, 20),
      supply("Banano", 2, 10),
      supply("Azúcar", 2, 10),
      supply("Viejo", 0, 10, false),
      supply("Sin mínimo", 0, 0),
    ];
    expect(lowStockAlerts(list).map((s) => s.name)).toEqual(["Conos", "Sin mínimo", "Azúcar", "Banano", "Leche"]);
  });

  it("formats quantities with their base unit", () => {
    expect(formatQuantity(1250, "g")).toBe("1,250 g");
    expect(formatQuantity(3, "unit")).toBe("3 u.");
    expect(formatQuantity(500, "ml")).toBe("500 ml");
  });

  it("changedSupplyFields keeps only real changes", () => {
    const current = { name: "Leche", minStock: 10, active: true };
    expect(changedSupplyFields(current, { name: "Leche", minStock: 20 })).toEqual({ minStock: 20 });
    expect(changedSupplyFields(current, { active: true })).toEqual({});
  });
});

describe("recipe consumption (StockService)", () => {
  const recipe = [
    { supplyId: 3, quantity: 80 },
    { supplyId: 1, quantity: 1 },
  ];

  it("multiplies each line by the sold quantity, in supply id order", () => {
    expect(explodeRecipe(recipe, 3)).toEqual([
      { supplyId: 1, quantity: 3 },
      { supplyId: 3, quantity: 240 },
    ]);
  });

  it("adds up a supply that appears twice", () => {
    expect(explodeRecipe([{ supplyId: 2, quantity: 10 }, { supplyId: 2, quantity: 5 }], 2)).toEqual([{ supplyId: 2, quantity: 30 }]);
  });

  it("an empty recipe consumes nothing", () => {
    expect(explodeRecipe([], 5)).toEqual([]);
  });

  it.each([0, -1, 1.5, Number.NaN])("rejects a sold quantity of %s", (quantity) => {
    expect(() => explodeRecipe(recipe, quantity)).toThrow(InvalidQuantityError);
  });

  it.each([0, -80, 2.5])("rejects a recipe line of %s base units (no fractions of g/ml/unit)", (quantity) => {
    expect(() => explodeRecipe([{ supplyId: 1, quantity }], 1)).toThrow(InvalidQuantityError);
  });

  it("rejects a consumption beyond safe integers instead of losing precision", () => {
    expect(() => explodeRecipe([{ supplyId: 1, quantity: Number.MAX_SAFE_INTEGER }], 2)).toThrow(InvalidQuantityError);
  });

  it("plans the consumption when the stock covers it exactly", () => {
    const plan = planRecipeConsumption(recipe, 2, new Map([[1, 2], [3, 160]]));
    expect(plan).toEqual({ ok: true, value: [{ supplyId: 1, quantity: 2 }, { supplyId: 3, quantity: 160 }] });
  });

  it("refuses without stock and reports every shortage (missing supplies count as 0)", () => {
    const plan = planRecipeConsumption(recipe, 2, new Map([[3, 159]]));
    expect(plan).toEqual({
      ok: false,
      error: [
        { supplyId: 1, required: 2, available: 0 },
        { supplyId: 3, required: 160, available: 159 },
      ],
    });
  });

  it("findShortages is empty when everything is covered", () => {
    expect(findShortages([{ supplyId: 1, quantity: 5 }], new Map([[1, 5]]))).toEqual([]);
  });
});

describe("inventory DTOs (Zod, strict)", () => {
  it("creates a supply with normalised name and integer base units", () => {
    expect(CreateSupplySchema.parse({ name: "  Helado   de mora ", unit: "g", minStock: 1000, initialQty: 5000 })).toEqual({
      name: "Helado de mora",
      unit: "g",
      minStock: 1000,
      initialQty: 5000,
    });
  });

  it.each([
    [{ name: "X", unit: "kg", minStock: 0 }, "unit"],
    [{ name: "X", unit: "g", minStock: -1 }, "minStock"],
    [{ name: "X", unit: "g", minStock: 2.5 }, "minStock"],
    [{ name: "X", unit: "g", minStock: 0, initialQty: 0.5 }, "initialQty"],
    [{ name: "X", unit: "g", minStock: MAX_QUANTITY + 1 }, "minStock"],
    [{ name: "   ", unit: "g", minStock: 0 }, "name"],
    [{ name: "X", unit: "g", minStock: 0, stockQty: 10 }, ""],
  ])("rejects %j (path %s)", (body, path) => {
    const parsed = CreateSupplySchema.safeParse(body);
    expect(parsed.success).toBe(false);
    expect(parsed.error!.issues.map((i) => i.path.join("."))).toContain(path);
  });

  it("an update needs a version and at least one change; the unit and stock are not editable", () => {
    expect(UpdateSupplySchema.safeParse({ expectedVersion: 1 }).success).toBe(false);
    expect(UpdateSupplySchema.safeParse({ expectedVersion: 1, minStock: 5 }).success).toBe(true);
    expect(UpdateSupplySchema.safeParse({ expectedVersion: 1, unit: "ml" }).success).toBe(false);
    expect(UpdateSupplySchema.safeParse({ expectedVersion: 1, stockQty: 5 }).success).toBe(false);
  });

  it("a stock entry needs the ledger position, a positive integer quantity and a reason", () => {
    expect(StockEntrySchema.parse({ expectedSeq: 0, quantity: 500, reason: " Compra  semanal " })).toEqual({ expectedSeq: 0, quantity: 500, reason: "Compra semanal" });
    for (const bad of [
      { expectedSeq: 0, quantity: 0, reason: "Compra" },
      { expectedSeq: 0, quantity: -5, reason: "Compra" },
      { expectedSeq: 0, quantity: 1.5, reason: "Compra" },
      { expectedSeq: 0, quantity: 5, reason: "  " },
      { expectedSeq: 0, quantity: 5 },
      { quantity: 5, reason: "Compra" },
      { expectedSeq: 0, quantity: 5, reason: "Compra", type: "ADJUST" },
    ]) {
      expect(StockEntrySchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it("a recipe accepts an empty list and refuses duplicates, fractions, zero and too many lines", () => {
    expect(RecipeSchema.safeParse({ expectedVersion: 1, items: [] }).success).toBe(true);
    expect(RecipeSchema.safeParse({ expectedVersion: 1, items: [{ supplyId: 1, quantity: 80 }] }).success).toBe(true);
    expect(RecipeSchema.safeParse({ expectedVersion: 1, items: [{ supplyId: 1, quantity: 80 }, { supplyId: 1, quantity: 5 }] }).success).toBe(false);
    expect(RecipeSchema.safeParse({ expectedVersion: 1, items: [{ supplyId: 1, quantity: 0.5 }] }).success).toBe(false);
    expect(RecipeSchema.safeParse({ expectedVersion: 1, items: [{ supplyId: 1, quantity: 0 }] }).success).toBe(false);
    const many = Array.from({ length: 21 }, (_, i) => ({ supplyId: i + 1, quantity: 1 }));
    expect(RecipeSchema.safeParse({ expectedVersion: 1, items: many }).success).toBe(false);
    expect(RecipeSchema.safeParse({ items: [] }).success).toBe(false);
  });

  it("the history limit defaults to 50 and stays within 1–200", () => {
    expect(MovementLimitSchema.parse(undefined)).toBe(50);
    expect(MovementLimitSchema.parse("10")).toBe(10);
    expect(MovementLimitSchema.safeParse("0").success).toBe(false);
    expect(MovementLimitSchema.safeParse("500").success).toBe(false);
  });
});
