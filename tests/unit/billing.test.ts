import { describe, expect, it } from "vitest";
import { InvoiceListQuerySchema, invoiceQueryFromParams, VoidInvoiceSchema } from "@/modules/billing/application/billing.dto";
import { VOID_MESSAGE } from "@/modules/billing/application/billing-service";
import { parseInvoiceNumberQuery, turnNumber, turnQrText, VOID_REASON_MAX, VOID_REASON_MIN } from "@/modules/billing/domain/invoice";
import { shopDayRangeMs, shopDayStartMs } from "@/shared/domain/shop-calendar";
import { assertTransition, INVOICE_TRANSITIONS, SALE_TRANSITIONS } from "@/modules/sales/domain/state-machines";

describe("VoidInvoiceSchema (T3)", () => {
  it("normalises the reason: NFC, trimmed, inner whitespace collapsed", () => {
    expect(VoidInvoiceSchema.parse({ reason: "  Cliente   devolvió\n el pedido  " })).toEqual({ reason: "Cliente devolvió el pedido" });
    expect(VoidInvoiceSchema.parse({ reason: "Cliente devolvió el pedido" }).reason).toBe("Cliente devolvió el pedido");
  });

  it(`accepts ${VOID_REASON_MIN}–${VOID_REASON_MAX} characters after normalisation and nothing outside`, () => {
    expect(VoidInvoiceSchema.safeParse({ reason: "x".repeat(VOID_REASON_MIN) }).success).toBe(true);
    expect(VoidInvoiceSchema.safeParse({ reason: "x".repeat(VOID_REASON_MAX) }).success).toBe(true);
    expect(VoidInvoiceSchema.safeParse({ reason: "x".repeat(VOID_REASON_MIN - 1) }).success).toBe(false);
    expect(VoidInvoiceSchema.safeParse({ reason: "x".repeat(VOID_REASON_MAX + 1) }).success).toBe(false);
    // Padding does not count: 9 characters surrounded by spaces is still too short.
    expect(VoidInvoiceSchema.safeParse({ reason: `     ${"x".repeat(VOID_REASON_MIN - 1)}     ` }).success).toBe(false);
  });

  it("requires a string reason and rejects unknown fields", () => {
    for (const body of [{}, { reason: null }, { reason: 1234567890 }, { reason: "           " }, { reason: "Motivo suficiente", userId: 1 }]) {
      expect(VoidInvoiceSchema.safeParse(body).success, JSON.stringify(body)).toBe(false);
    }
  });
});

describe("sale and invoice state machines (ARCHITECTURE §10)", () => {
  it("allow only COMPLETED → VOIDED and ISSUED → VOIDED", () => {
    expect(() => assertTransition("sale", SALE_TRANSITIONS, "COMPLETED", "VOIDED")).not.toThrow();
    expect(() => assertTransition("invoice", INVOICE_TRANSITIONS, "ISSUED", "VOIDED")).not.toThrow();
  });

  it("VOIDED is terminal: no void twice, no reopening", () => {
    expect(() => assertTransition("sale", SALE_TRANSITIONS, "VOIDED", "VOIDED")).toThrow(/not allowed/);
    expect(() => assertTransition("sale", SALE_TRANSITIONS, "VOIDED", "COMPLETED")).toThrow(/not allowed/);
    expect(() => assertTransition("invoice", INVOICE_TRANSITIONS, "VOIDED", "VOIDED")).toThrow(/not allowed/);
    expect(() => assertTransition("invoice", INVOICE_TRANSITIONS, "VOIDED", "ISSUED")).toThrow(/not allowed/);
    expect(() => assertTransition("invoice", INVOICE_TRANSITIONS, "ISSUED", "ISSUED")).toThrow(/not allowed/);
  });
});

describe("void wording (T13)", () => {
  it("never speaks of refunds or reversals of the simulated payment", () => {
    expect(VOID_MESSAGE).not.toMatch(/reembolso|reverso|revers/i);
    expect(VOID_MESSAGE).toMatch(/simulado/);
  });
});

describe("shop calendar days (America/Guayaquil, UTC−5)", () => {
  it("a day starts at 05:00 UTC and the range covers both ends", () => {
    expect(shopDayStartMs("2026-12-11")).toBe(Date.UTC(2026, 11, 11, 5));
    expect(shopDayRangeMs("2026-12-11", "2026-12-11")).toEqual({ fromMs: Date.UTC(2026, 11, 11, 5), toMs: Date.UTC(2026, 11, 12, 5) });
    expect(shopDayRangeMs()).toEqual({ fromMs: undefined, toMs: undefined });
  });

  it("rejects days that do not exist or are malformed", () => {
    for (const bad of ["2026-02-30", "2026-13-01", "2026-1-01", "11/12/2026", ""]) expect(() => shopDayStartMs(bad), bad).toThrow(RangeError);
  });
});

describe("invoice number search", () => {
  it("accepts the printed number or its last part, with or without zeros", () => {
    expect(parseInvoiceNumberQuery("001-001-000000042")).toBe(42);
    expect(parseInvoiceNumberQuery("000000042")).toBe(42);
    expect(parseInvoiceNumberQuery(" 42 ")).toBe(42);
    for (const bad of ["0", "abc", "001-000000042", "1234567890", "-42"]) expect(parseInvoiceNumberQuery(bad), bad).toBeNull();
  });
});

describe("InvoiceListQuerySchema", () => {
  const parse = (params: string) => InvoiceListQuerySchema.safeParse(invoiceQueryFromParams(new URLSearchParams(params)));

  it("blank values are no filter; page defaults to 1", () => {
    expect(parse("from=&to=&status=&method=&number=")).toMatchObject({ success: true, data: { page: 1 } });
    expect(parse("page=3&status=VOIDED&method=TRANSFER&number=001-001-000000007&from=2026-12-01&to=2026-12-11")).toMatchObject({
      success: true,
      data: { page: 3, status: "VOIDED", method: "TRANSFER", number: 7, from: "2026-12-01", to: "2026-12-11" },
    });
  });

  it("rejects unknown states and methods, bad numbers, impossible dates, inverted ranges and page 0", () => {
    for (const bad of ["status=PAID", "method=CHEQUE", "number=abc", "from=2026-02-31", "from=2026-12-10&to=2026-12-01", "page=0", "page=x"]) {
      expect(parse(bad).success, bad).toBe(false);
    }
  });

  it("reads the first value of a key from page search params", () => {
    expect(invoiceQueryFromParams({ status: ["VOIDED", "ISSUED"], page: "2" })).toMatchObject({ status: "VOIDED", page: "2", from: undefined });
  });
});

describe("demo turn number (D-044)", () => {
  it("is the invoice sequence modulo 100 with two digits", () => {
    expect(turnNumber("001-001-000000123")).toBe("23");
    expect(turnNumber("001-001-000000007")).toBe("07");
    expect(turnNumber("001-001-000000099")).toBe("99");
    expect(turnNumber("001-001-000000100")).toBe("00");
    expect(turnNumber("001-001-000000101")).toBe("01");
  });
  it("encodes a text that says it is a demonstration", () => {
    expect(turnQrText("001-001-000000123")).toBe("Rosinelda · Turno 23 · Factura 001-001-000000123 · Código de demostración");
  });
});
