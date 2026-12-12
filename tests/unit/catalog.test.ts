import { describe, expect, it } from "vitest";
import {
  CreateCategorySchema,
  CreateProductSchema,
  ProductScopeSchema,
  UpdateCategorySchema,
  UpdateProductSchema,
} from "@/modules/catalog/application/catalog.dto";
import { bumpsVersion, changedFields, isSellable, MAX_PRICE_CENTS, type ProductFields } from "@/modules/catalog/domain/product";
import { parseIdParam } from "@/shared/http";
import { Money } from "@/shared/money";

const base: ProductFields = {
  name: "Copa Mix",
  description: null,
  categoryId: 3,
  priceCents: 375,
  imageUrl: null,
  active: true,
};

describe("product rules (M1, D-011)", () => {
  it("keeps only the fields that really change", () => {
    expect(changedFields(base, { name: "Copa Mix", priceCents: 400, description: null })).toEqual({ priceCents: 400 });
    expect(changedFields(base, {})).toEqual({});
    expect(changedFields(base, { imageUrl: "https://x/y.webp", active: true })).toEqual({ imageUrl: "https://x/y.webp" });
  });

  it.each([
    [{ priceCents: 400 }, true],
    [{ name: "Copa Mix grande" }, true],
    [{ active: false }, true],
    [{ categoryId: 4 }, true],
    [{ description: "Nueva" }, false],
    [{ imageUrl: "https://x/y.webp" }, false],
    [{}, false],
  ] as const)("%o bumps the version: %s", (changes, expected) => {
    expect(bumpsVersion(changes)).toBe(expected);
  });

  it("sells a product only when it and its category are active", () => {
    expect(isSellable({ active: true }, { active: true })).toBe(true);
    expect(isSellable({ active: false }, { active: true })).toBe(false);
    expect(isSellable({ active: true }, { active: false })).toBe(false);
    expect(isSellable({ active: false }, { active: false })).toBe(false);
  });
});

describe("catalogue DTOs (T3)", () => {
  const valid = { name: "  Copa   Rosinelda ", categoryId: 1, priceCents: 450 };

  it("normalises the name and fills nothing it was not given", () => {
    expect(CreateProductSchema.parse(valid)).toEqual({ name: "Copa Rosinelda", categoryId: 1, priceCents: 450 });
    expect(CreateProductSchema.parse({ ...valid, description: "   " }).description).toBeNull();
  });

  it("accepts a price typed in dollars once converted with Money (no floats)", () => {
    expect(CreateProductSchema.parse({ ...valid, priceCents: Money.parse("4.50").cents }).priceCents).toBe(450);
    expect(Money.parse("0.10").cents + Money.parse("0.20").cents).toBe(30);
  });

  it.each([
    ["fractional cents", { priceCents: 4.5 }],
    ["negative price", { priceCents: -1 }],
    ["price over the maximum", { priceCents: MAX_PRICE_CENTS + 1 }],
    ["price as string", { priceCents: "450" }],
    ["blank name", { name: "   " }],
    ["name over 80 characters", { name: "x".repeat(81) }],
    ["category id zero", { categoryId: 0 }],
    ["unknown field", { stock: 5 }],
    ["version on create", { version: 2 }],
  ])("rejects %s", (_label, override) => {
    expect(CreateProductSchema.safeParse({ ...valid, ...override }).success).toBe(false);
  });

  it("accepts the price limits", () => {
    expect(CreateProductSchema.safeParse({ ...valid, priceCents: 0 }).success).toBe(true);
    expect(CreateProductSchema.safeParse({ ...valid, priceCents: MAX_PRICE_CENTS }).success).toBe(true);
  });

  it("an update needs the expected version and at least one change", () => {
    expect(UpdateProductSchema.safeParse({ priceCents: 500 }).success).toBe(false);
    expect(UpdateProductSchema.safeParse({ expectedVersion: 1 }).success).toBe(false);
    expect(UpdateProductSchema.parse({ expectedVersion: 1, active: false })).toEqual({ expectedVersion: 1, active: false });
    expect(UpdateProductSchema.safeParse({ expectedVersion: 1, imageUrl: null }).success).toBe(true);
    expect(UpdateProductSchema.safeParse({ expectedVersion: 1, id: 7 }).success).toBe(false);
  });

  it("validates categories and the list scope", () => {
    expect(CreateCategorySchema.parse({ name: " Bebidas " })).toEqual({ name: "Bebidas" });
    expect(CreateCategorySchema.safeParse({ name: "Bebidas", slug: "x" }).success).toBe(false);
    expect(CreateCategorySchema.safeParse({ name: "Bebidas", sortOrder: 1000 }).success).toBe(false);
    expect(UpdateCategorySchema.safeParse({}).success).toBe(false);
    expect(ProductScopeSchema.parse(undefined)).toBe("sellable");
    expect(ProductScopeSchema.safeParse("inactive").success).toBe(false);
  });
});

describe("parseIdParam", () => {
  it("accepts positive integers only; anything else is a 404", () => {
    expect(parseIdParam("42")).toBe(42);
    for (const bad of ["0", "-1", "1.5", "abc", "01", "", "1e3", "99999999999999999"]) {
      expect(() => parseIdParam(bad), bad).toThrow(expect.objectContaining({ kind: "NOT_FOUND" }));
    }
  });
});
