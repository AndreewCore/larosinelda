import { describe, expect, it } from "vitest";
import { CreateProductSchema } from "@/modules/catalog/application/catalog.dto";
import { MAX_PRICE_CENTS } from "@/modules/catalog/domain/product";
import { CreateSupplySchema, StockEntrySchema, UpdateSupplySchema } from "@/modules/inventory/application/inventory.dto";
import { MAX_QUANTITY } from "@/modules/inventory/domain/supply";
import { checkoutRequestSchema } from "@/modules/sales/application/checkout.dto";
import { MAX_ORDER_LINES } from "@/modules/sales/application/limits";
import { isLeaseExpired } from "@/modules/sales/domain/lease";
import { MAX_LINE_QUANTITY, normalizeCheckout, OrderLineError } from "@/modules/sales/domain/normalize";
import { InsufficientCashError, simulatePayment } from "@/modules/sales/domain/payment";
import { DiscountTooLargeError, quoteOrder } from "@/modules/sales/domain/pricing";
import { UpdateSettingsSchema } from "@/modules/settings/application/settings.dto";
import { isValidIvaRate, MAX_IVA_RATE_BP, parseIvaPercent } from "@/modules/settings/domain/iva";
import { shopDayRangeMs } from "@/shared/domain/shop-calendar";
import { checkImageFile, MAX_IMAGE_BYTES } from "@/shared/images/image-file";

// Phase 8: robust boundary value analysis (RBVA). Each limit is tested on both
// sides — min−1, min, min+1, nominal, max−1, max, max+1 — where earlier phases
// only tested the outside. The table in TEST_PLAN.md lists every boundary.

const order = (lines: number, quantity = 1) => ({
  lines: Array.from({ length: lines }, (_, i) => ({ productId: i + 1, quantity })),
  payment: { method: "CASH", tenderedCents: 500 },
  expectedTotalCents: 500,
});

describe("RBVA: distinct lines per order (1–30)", () => {
  it.each([
    [0, false], // min − 1: empty cart
    [1, true], // min
    [2, true], // min + 1
    [15, true], // nominal
    [MAX_ORDER_LINES - 1, true], // 29
    [MAX_ORDER_LINES, true], // 30
    [MAX_ORDER_LINES + 1, false], // 31
  ])("%i lines → %s", (lines, accepted) => {
    expect(checkoutRequestSchema.safeParse(order(lines)).success).toBe(accepted);
  });
});

describe("RBVA: quantity per line (1–99)", () => {
  it.each([
    [0, false],
    [1, true],
    [2, true],
    [50, true],
    [MAX_LINE_QUANTITY - 1, true],
    [MAX_LINE_QUANTITY, true],
    [MAX_LINE_QUANTITY + 1, false],
  ])("quantity %i → %s", (quantity, accepted) => {
    expect(checkoutRequestSchema.safeParse(order(1, quantity)).success).toBe(accepted);
  });

  it.each([
    [98, 1, true],
    [99, 0, null], // a 0 line is refused by the DTO before merging
    [99, 1, false],
  ])("the same product twice merges %i + %i: within 99 → %s", (a, b, accepted) => {
    const request = {
      lines: [
        { productId: 7, quantity: a },
        { productId: 7, quantity: b },
      ],
      payment: { method: "CASH" as const, tenderedCents: 500 },
      expectedTotalCents: 500,
    };
    if (accepted === null) return expect(checkoutRequestSchema.safeParse(request).success).toBe(false);
    if (accepted) expect(normalizeCheckout(request, 1).lines).toEqual([{ productId: 7, quantity: a + b }]);
    else expect(() => normalizeCheckout(request, 1)).toThrow(OrderLineError);
  });
});

describe("RBVA: product price (0 – $1,000.00)", () => {
  const product = (priceCents: number) => ({ name: "Copa", categoryId: 1, priceCents });
  it.each([
    [-1, false],
    [0, true], // a free product (e.g. a courtesy topping) is allowed
    [1, true], // one cent
    [450, true],
    [MAX_PRICE_CENTS - 1, true],
    [MAX_PRICE_CENTS, true],
    [MAX_PRICE_CENTS + 1, false],
  ])("%i cents → %s", (priceCents, accepted) => {
    expect(CreateProductSchema.safeParse(product(priceCents)).success).toBe(accepted);
  });
});

describe("RBVA: supply quantities (integer base units, up to 1,000,000)", () => {
  const supply = (minStock: number, initialQty?: number) => ({ name: "Hielo", unit: "g", minStock, ...(initialQty === undefined ? {} : { initialQty }) });
  const table = [
    [-1, false],
    [0, true],
    [1, true],
    [5000, true],
    [MAX_QUANTITY - 1, true],
    [MAX_QUANTITY, true],
    [MAX_QUANTITY + 1, false],
  ] as const;

  it.each(table)("minimum stock %i → %s (on create and on edit)", (minStock, accepted) => {
    expect(CreateSupplySchema.safeParse(supply(minStock)).success).toBe(accepted);
    expect(UpdateSupplySchema.safeParse({ expectedVersion: 1, minStock }).success).toBe(accepted);
  });

  it.each(table)("initial stock %i → %s", (initialQty, accepted) => {
    expect(CreateSupplySchema.safeParse(supply(0, initialQty)).success).toBe(accepted);
  });

  it.each([
    [0, false], // an entry adds something: zero is refused
    [1, true],
    [2, true],
    [500, true],
    [MAX_QUANTITY - 1, true],
    [MAX_QUANTITY, true],
    [MAX_QUANTITY + 1, false],
  ])("stock entry of %i → %s", (quantity, accepted) => {
    expect(StockEntrySchema.safeParse({ expectedSeq: 0, quantity, reason: "Compra" }).success).toBe(accepted);
  });
});

describe("RBVA: IVA rate (0–100 %, at most two decimals)", () => {
  it.each([
    ["-1", null],
    ["0", 0],
    ["0.01", 1],
    ["15", 1500],
    ["99.99", 9999],
    ["100", 10_000],
    ["100.01", null],
    ["15.255", null], // three decimals
    ["0.001", null],
  ])("typed %j → %j bp", (input, bp) => {
    expect(parseIvaPercent(input)).toBe(bp);
  });

  it.each([
    [-1, false],
    [0, true],
    [1, true],
    [1500, true],
    [MAX_IVA_RATE_BP - 1, true],
    [MAX_IVA_RATE_BP, true],
    [MAX_IVA_RATE_BP + 1, false],
    [1500.5, false],
  ])("%d bp → %s (domain and settings DTO agree)", (bp, accepted) => {
    expect(isValidIvaRate(bp)).toBe(accepted);
    expect(UpdateSettingsSchema.safeParse({ ivaRateBp: bp, expectedVersion: 1 }).success).toBe(accepted);
  });
});

describe("RBVA: lease expiry (T8) at the exact millisecond, with an injected clock", () => {
  const LEASE = 1_765_500_000_000;
  it.each([
    [LEASE - 1, false], // 1 ms before: still owned
    [LEASE, false], // the expiry instant itself: still owned
    [LEASE + 1, true], // 1 ms after: can be taken over
  ])("now = lease %s → expired %s", (now, expired) => {
    expect(isLeaseExpired(LEASE, now)).toBe(expired);
  });
});

describe("RBVA: Ecuador midnight in the invoice date filter", () => {
  /** Epoch ms of Ecuador's local time (UTC−5, no DST), written independently of the code under test. */
  const ecuador = (y: number, m: number, d: number, h = 0, min = 0, s = 0, ms = 0) => Date.UTC(y, m - 1, d, h + 5, min, s, ms);
  /** The repository's rule: issuedAt ≥ fromMs and issuedAt < toMs. */
  const inRange = (t: number, from: string, to: string) => {
    const { fromMs, toMs } = shopDayRangeMs(from, to);
    return t >= fromMs! && t < toMs!;
  };

  it.each([
    ["day before, 23:59:59.999", ecuador(2026, 12, 9, 23, 59, 59, 999), false],
    ["first instant, 00:00:00.000", ecuador(2026, 12, 10), true],
    ["00:00:00.001", ecuador(2026, 12, 10, 0, 0, 0, 1), true],
    ["midday", ecuador(2026, 12, 10, 12), true],
    ["23:59:59.998", ecuador(2026, 12, 10, 23, 59, 59, 998), true],
    ["last instant, 23:59:59.999", ecuador(2026, 12, 10, 23, 59, 59, 999), true],
    ["next day, 00:00:00.000", ecuador(2026, 12, 11), false],
  ])("filter 2026-12-10..2026-12-10 — %s → %s", (_label, t, included) => {
    expect(inRange(t, "2026-12-10", "2026-12-10")).toBe(included);
  });
});

describe("RBVA: upload size (1 byte – 4 MB)", () => {
  /** A buffer of `size` bytes starting with a JPEG signature (when it fits). */
  const jpeg = (size: number) => {
    const bytes = new Uint8Array(size);
    bytes.set([0xff, 0xd8, 0xff].slice(0, size));
    return bytes;
  };
  it.each([
    [0, "IMAGE_EMPTY"],
    [3, null], // the smallest file that carries a signature
    [MAX_IMAGE_BYTES - 1, null],
    [MAX_IMAGE_BYTES, null],
    [MAX_IMAGE_BYTES + 1, "IMAGE_TOO_LARGE"],
  ])("%i bytes → %s", (size, code) => {
    const check = checkImageFile(jpeg(size));
    if (code === null) expect(check).toEqual({ ok: true, contentType: "image/jpeg", extension: "jpg" });
    else expect(check).toMatchObject({ ok: false, code });
  });
});

describe("RBVA: discount and cash at the cent", () => {
  const line = { productId: 1, unitPriceCents: 500, quantity: 2 }; // subtotal $10.00

  it.each([
    [999, 1, 0], // one cent below the subtotal: 1 cent taxable, IVA rounds to 0
    [1000, 0, 0], // equal to the subtotal: total 0
  ])("amount discount %i on a subtotal of 1000 → taxable %i, IVA %i", (cents, taxable, iva) => {
    expect(quoteOrder([line], { type: "AMOUNT", cents }, 1500)).toMatchObject({ discountCents: cents, taxableCents: taxable, ivaCents: iva, totalCents: taxable + iva });
  });

  it("one cent above the subtotal is refused", () => {
    expect(() => quoteOrder([line], { type: "AMOUNT", cents: 1001 }, 1500)).toThrow(DiscountTooLargeError);
  });

  it.each([
    [1548, null],
    [1549, 0],
    [1550, 1], // one cent above the total: one cent of change
  ])("cash %i for a total of 1549 → change %j", (tenderedCents, change) => {
    if (change === null) expect(() => simulatePayment({ method: "CASH", tenderedCents }, 1549)).toThrow(InsufficientCashError);
    else expect(simulatePayment({ method: "CASH", tenderedCents }, 1549)).toEqual({ decision: "APPROVED", changeCents: change });
    const request = { ...order(1), payment: { method: "CASH", tenderedCents }, expectedTotalCents: 1549 };
    expect(checkoutRequestSchema.safeParse(request).success).toBe(change !== null);
  });
});
