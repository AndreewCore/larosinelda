import { describe, expect, it } from "vitest";
import { suggestRestock } from "@/modules/inventory/domain/restock";

describe("suggestRestock (D-046)", () => {
  it("without sales in 7 days the target is twice the minimum", () => {
    const s = suggestRestock({ stockQty: 300, minStock: 800, unit: "g" }, 0);
    expect(s).toMatchObject({ target: 1600, quantity: 1300, consumed: 0 });
    expect(s.reason).toBe("Reponer 1,300 g: sin ventas en 7 días, el objetivo es el doble del mínimo (1,600 g).");
  });

  it("with sales, 7 days of average consumption beat twice the minimum", () => {
    const s = suggestRestock({ stockQty: 750, minStock: 800, unit: "g" }, 2_450);
    // daily 350 g × 7 = 2,450 g > 1,600 g; missing 1,700 g.
    expect(s).toMatchObject({ target: 2450, quantity: 1700 });
    expect(s.reason).toBe("Reponer 1,700 g: el consumo de 7 días es de 2,450 g y el mínimo es 800 g.");
  });

  it("stock already at or over the target suggests 0, never negative", () => {
    expect(suggestRestock({ stockQty: 2000, minStock: 800, unit: "g" }, 0).quantity).toBe(0);
    expect(suggestRestock({ stockQty: 2000, minStock: 800, unit: "g" }, 0).reason).toMatch(/^No hace falta reponer/);
  });

  it("rounds up to 100 for g and ml and to 1 for units", () => {
    expect(suggestRestock({ stockQty: 1, minStock: 500, unit: "ml" }, 0).quantity).toBe(1000);
    expect(suggestRestock({ stockQty: 999, minStock: 500, unit: "g" }, 0).quantity).toBe(100);
    expect(suggestRestock({ stockQty: 7, minStock: 15, unit: "unit" }, 40).quantity).toBe(33);
  });
});
