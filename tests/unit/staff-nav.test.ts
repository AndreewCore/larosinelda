import { describe, expect, it } from "vitest";
import { ADMIN_NAV, adminAreaFor, adminNavFor, POS_NAV, posNavFor } from "@/components/staff/nav-items";
import { can } from "@/modules/auth/domain/policy";
import { ROLES } from "@/modules/auth/domain/roles";

// Phase 10.0 (D-036): the till's links depend on the role, through the policy.
describe("posNavFor", () => {
  it("gives the administrator the till sections plus a way back to the panel", () => {
    expect(posNavFor("ADMIN").map((i) => [i.label, i.href])).toEqual([
      ["Caja", "/pos"],
      ["Facturas", "/pos/facturas"],
      ["Cocina", "/pos/cocina"],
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
    expect(POS_NAV.map((i) => i.label)).toEqual(["Caja", "Facturas", "Cocina"]);
  });
});

// Phase 11.4 (D-042): the panel's frame shows its sections only to whoever may enter it.
describe("adminNavFor", () => {
  it("gives the administrator the 10 panel sections, «Usuarios» and «Cocina» included (D-043, D-047)", () => {
    expect(adminNavFor("ADMIN")).toEqual(ADMIN_NAV);
    expect(adminNavFor("ADMIN")).toHaveLength(10);
    expect(adminNavFor("ADMIN").find((i) => i.href === "/admin/usuarios")).toMatchObject({ label: "Usuarios", icon: "users" });
  });

  it("gives the cashier the till's links and no /admin link", () => {
    expect(adminNavFor("CASHIER")).toEqual(posNavFor("CASHIER"));
    expect(adminNavFor("CASHIER").some((i) => i.href.startsWith("/admin"))).toBe(false);
  });

  it.each(ROLES)("shows the panel sections to %s exactly when the policy grants admin.access", (role) => {
    expect(adminNavFor(role) === ADMIN_NAV).toBe(can(role, "admin.access"));
    if (!can(role, "admin.access")) expect(adminNavFor(role).some((i) => i.href.startsWith("/admin"))).toBe(false);
  });
});

// Phase 11.5 (D-043): the panel frame's name follows the role like its links.
describe("adminAreaFor", () => {
  it("names the frame «Administración» for the administrator and «Caja» for the cashier", () => {
    expect(adminAreaFor("ADMIN")).toBe("Administración");
    expect(adminAreaFor("CASHIER")).toBe("Caja");
  });

  it.each(ROLES)("names it «Administración» for %s exactly when the policy grants admin.access", (role) => {
    expect(adminAreaFor(role) === "Administración").toBe(can(role, "admin.access"));
  });
});
