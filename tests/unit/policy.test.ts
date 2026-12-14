import { describe, expect, it } from "vitest";
import { CHOOSE_PASSWORD_PATH, homeFor, postLoginPath, resolvePostLoginPath } from "@/modules/auth/application/navigation";
import { ACTIONS, ACTION_LABEL, allowedActions, can, type Action } from "@/modules/auth/domain/policy";
import { ROLES, isRole, type Role } from "@/modules/auth/domain/roles";

/**
 * The full role × action matrix, written out by hand so any change to the
 * policy has to be made here too (M7: the cashier sells and consults only).
 */
const MATRIX: Record<Action, Record<Role, boolean>> = {
  "admin.access": { ADMIN: true, CASHIER: false },
  "pos.access": { ADMIN: true, CASHIER: true },
  "catalog.read": { ADMIN: true, CASHIER: true },
  "catalog.manage": { ADMIN: true, CASHIER: false },
  "inventory.read": { ADMIN: true, CASHIER: true },
  "inventory.manage": { ADMIN: true, CASHIER: false },
  "sales.checkout": { ADMIN: true, CASHIER: true },
  "sales.read": { ADMIN: true, CASHIER: true },
  "invoices.read": { ADMIN: true, CASHIER: true },
  "invoices.print": { ADMIN: true, CASHIER: true },
  "invoices.void": { ADMIN: true, CASHIER: false },
  "dashboard.read": { ADMIN: true, CASHIER: false },
  "settings.manage": { ADMIN: true, CASHIER: false },
  "site.manage": { ADMIN: true, CASHIER: false },
  "operations.recover": { ADMIN: true, CASHIER: false },
  "users.manage": { ADMIN: true, CASHIER: false },
  "kitchen.manage": { ADMIN: true, CASHIER: true },
};

describe("can(role, action)", () => {
  it("the matrix covers exactly every action and role", () => {
    expect(Object.keys(MATRIX).sort()).toEqual([...ACTIONS].sort());
    for (const row of Object.values(MATRIX)) expect(Object.keys(row).sort()).toEqual([...ROLES].sort());
  });

  const cells = ACTIONS.flatMap((action) => ROLES.map((role) => [role, action, MATRIX[action][role]] as const));
  it.each(cells)("%s → %s = %s", (role, action, expected) => {
    expect(can(role, action)).toBe(expected);
  });

  it("the cashier cannot edit catalogue, prices or inventory (M7)", () => {
    expect(can("CASHIER", "catalog.manage")).toBe(false);
    expect(can("CASHIER", "inventory.manage")).toBe(false);
    expect(can("CASHIER", "settings.manage")).toBe(false);
  });

  it("only the administrator manages users (D-043)", () => {
    expect(can("ADMIN", "users.manage")).toBe(true);
    expect(can("CASHIER", "users.manage")).toBe(false);
    expect(ACTION_LABEL["users.manage"]).toMatch(/usuarios/);
  });

  it("allowedActions follows the policy and every action has a label", () => {
    expect(allowedActions("ADMIN")).toEqual([...ACTIONS]);
    expect(allowedActions("CASHIER")).toEqual(ACTIONS.filter((a) => MATRIX[a].CASHIER));
    for (const action of ACTIONS) expect(ACTION_LABEL[action].length).toBeGreaterThan(0);
  });

  it("isRole only accepts known roles", () => {
    expect(isRole("ADMIN")).toBe(true);
    expect(isRole("CASHIER")).toBe(true);
    expect(isRole("admin")).toBe(false);
    expect(isRole(undefined)).toBe(false);
  });
});

describe("post-login navigation", () => {
  it("a temporary password always goes to «Elige tu contraseña» first (D-043)", () => {
    expect(postLoginPath({ role: "CASHIER", mustChangePassword: true }, "/pos")).toBe(CHOOSE_PASSWORD_PATH);
    expect(postLoginPath({ role: "ADMIN", mustChangePassword: true }, undefined)).toBe("/cuenta/contrasena");
    expect(postLoginPath({ role: "ADMIN", mustChangePassword: false }, "/admin/usuarios")).toBe("/admin/usuarios");
    expect(postLoginPath({ role: "CASHIER", mustChangePassword: false }, "/admin")).toBe("/pos");
  });

  it("sends each role to its home", () => {
    expect(homeFor("ADMIN")).toBe("/admin");
    expect(homeFor("CASHIER")).toBe("/pos");
  });

  it.each([
    ["ADMIN", "/pos", "/pos"],
    ["ADMIN", "/admin/x?y=1", "/admin/x?y=1"],
    ["CASHIER", "/admin", "/pos"],
    ["CASHIER", "/pos", "/pos"],
    ["ADMIN", undefined, "/admin"],
    ["ADMIN", "//evil.example/admin", "/admin"],
    ["ADMIN", "https://evil.example/admin", "/admin"],
    ["ADMIN", "/administrator", "/admin"],
    ["CASHIER", "/pos\\evil", "/pos"],
  ] as const)("%s requesting %s goes to %s", (role, requested, expected) => {
    expect(resolvePostLoginPath(role, requested)).toBe(expected);
  });
});
