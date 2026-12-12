/** Staff roles (M7). Pure domain module: no framework or ORM imports. */
export const ROLES = ["ADMIN", "CASHIER"] as const;
export type Role = (typeof ROLES)[number];

/** Narrows an unknown value to a known role. */
export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

/** Spanish label shown in the UI. */
export const ROLE_LABEL: Record<Role, string> = {
  ADMIN: "Administrador",
  CASHIER: "Cajero",
};
