import { describe, expect, it } from "vitest";
import { ACTIONS, can } from "@/modules/auth/domain/policy";
import { dashboardQueryFromParams, DashboardQuerySchema } from "@/modules/dashboard/application/dashboard.dto";
import { completeMethodTotals } from "@/modules/dashboard/domain/metrics";
import { shopDayOf, shopDayWindow } from "@/shared/domain/shop-calendar";

const HOUR = 3_600_000;

describe("shop calendar (Ecuador, UTC−5, D-029)", () => {
  it.each([
    ["2026-12-10T05:00:00.000Z", "2026-12-10"], // 00:00:00.000 in Ecuador
    ["2026-12-10T04:59:59.999Z", "2026-12-09"], // 23:59:59.999 the day before
    ["2026-12-11T04:59:59.999Z", "2026-12-10"],
    ["2026-12-11T05:00:00.000Z", "2026-12-11"],
    ["2027-01-01T03:00:00.000Z", "2026-12-31"], // New Year's Eve, 22:00 in Ecuador
    ["2028-02-29T12:00:00.000Z", "2028-02-29"],
  ])("%s falls on %s", (iso, day) => {
    expect(shopDayOf(Date.parse(iso))).toBe(day);
  });

  it("a day's window is exactly 24 h starting at local midnight, and round-trips", () => {
    const { fromMs, toMs } = shopDayWindow("2026-12-10");
    expect(fromMs).toBe(Date.parse("2026-12-10T05:00:00.000Z"));
    expect(toMs - fromMs).toBe(24 * HOUR);
    expect(shopDayOf(fromMs)).toBe("2026-12-10");
    expect(shopDayOf(toMs - 1)).toBe("2026-12-10");
    expect(shopDayOf(toMs)).toBe("2026-12-11");
  });
});

describe("completeMethodTotals", () => {
  it("returns the three methods in canonical order with zeros for the missing ones", () => {
    expect(completeMethodTotals([{ method: "TRANSFER", salesCount: 2, totalCents: 920 }])).toEqual([
      { method: "CASH", salesCount: 0, totalCents: 0 },
      { method: "TEST_CARD", salesCount: 0, totalCents: 0 },
      { method: "TRANSFER", salesCount: 2, totalCents: 920 },
    ]);
  });
});

describe("DashboardQuerySchema", () => {
  it("accepts a real day or nothing (blank = today)", () => {
    expect(DashboardQuerySchema.parse({ day: "2026-12-10" })).toEqual({ day: "2026-12-10" });
    expect(DashboardQuerySchema.parse({ day: "  " })).toEqual({ day: undefined });
    expect(DashboardQuerySchema.parse({})).toEqual({});
  });

  it.each(["2026-02-30", "2026-13-01", "10/12/2026", "hoy", "2026-12-10T00:00"])("rejects %s", (day) => {
    expect(DashboardQuerySchema.safeParse({ day }).success).toBe(false);
  });

  it("reads only the first `day` from the URL", () => {
    expect(dashboardQueryFromParams(new URLSearchParams("day=2026-12-10&day=2026-12-11&x=1"))).toEqual({ day: "2026-12-10" });
    expect(dashboardQueryFromParams({ day: ["2026-12-09", "2026-12-10"] })).toEqual({ day: "2026-12-09" });
  });
});

describe("policy for the panel (M7)", () => {
  it("only the administrator reads the panel and closes interrupted operations", () => {
    expect(ACTIONS).toContain("dashboard.read");
    expect(can("ADMIN", "dashboard.read")).toBe(true);
    expect(can("ADMIN", "operations.recover")).toBe(true);
    expect(can("CASHIER", "dashboard.read")).toBe(false);
    expect(can("CASHIER", "operations.recover")).toBe(false);
  });
});
