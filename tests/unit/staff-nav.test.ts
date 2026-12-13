import { describe, expect, it } from "vitest";
import { POS_NAV, posNavFor } from "@/components/staff/nav-items";
import { can } from "@/modules/auth/domain/policy";
import { ROLES } from "@/modules/auth/domain/roles";

// Phase 10.0 (D-036): the till's links depend on the role, through the policy.
describe("posNavFor", () => {
  it("gives the administrator the till sections plus a way back to the panel", () => {
    expect(posNavFor("ADMIN").map((i) => [i.label, i.href])).toEqual([
      ["Caja", "/pos"],
      ["Facturas", "/pos/facturas"],
      ["Panel", "/admin"],
    ]);
  });

  it("gives the cashier only the till sections", () => {
    expect(posNavFor("CASHIER")).toEqual(POS_NAV);
    expect(posNavFor("CASHIER").some((i) => i.href.startsWith("/admin"))).toBe(false);
  });

  it.each(ROLES)("offers the panel to %s exactly when the policy grants admin.access", (role) => {
    expect(posNavFor(role).some((i) => i.href === "/admin")).toBe(can(role, "admin.access"));
  });

  it("keeps the till sections first and unchanged for every role", () => {
    for (const role of ROLES) expect(posNavFor(role).slice(0, POS_NAV.length)).toEqual(POS_NAV);
  });

  it("does not mutate the shared POS_NAV list", () => {
    posNavFor("ADMIN");
    expect(POS_NAV.map((i) => i.label)).toEqual(["Caja", "Facturas"]);
  });
});
