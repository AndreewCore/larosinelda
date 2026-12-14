import { can } from "@/modules/auth/domain/policy";
import type { Role } from "@/modules/auth/domain/roles";
import type { NavItem } from "./staff-nav";

// Only sections that exist; each phase adds its own link (no placeholder screens).
export const ADMIN_NAV: readonly NavItem[] = [
  { href: "/admin", label: "Panel", icon: "panel", exact: true },
  { href: "/admin/catalogo", label: "Catálogo", icon: "catalog" },
  { href: "/admin/inventario", label: "Inventario", icon: "inventory" },
  { href: "/admin/facturas", label: "Facturas", icon: "invoices" },
  { href: "/admin/sitio", label: "Sitio", icon: "site" },
  { href: "/admin/promociones", label: "Promociones", icon: "promotions" },
  { href: "/admin/usuarios", label: "Usuarios", icon: "users" },
  { href: "/admin/ajustes", label: "Ajustes", icon: "settings" },
  { href: "/pos", label: "Caja", icon: "till" },
  { href: "/pos/cocina", label: "Cocina", icon: "kitchen" },
];

/** The till's own sections, the same for every role. */
export const POS_NAV: readonly NavItem[] = [
  { href: "/pos", label: "Caja", icon: "till", exact: true },
  { href: "/pos/facturas", label: "Facturas", icon: "invoices" },
  { href: "/pos/cocina", label: "Cocina", icon: "kitchen" },
];

const PANEL_LINK: NavItem = { href: "/admin", label: "Panel", icon: "panel" };

/**
 * Till navigation for `role`. Whoever may enter the panel also gets a way
 * back to it (D-036); the decision is the policy's (D-020), never a role
 * comparison here, so a future role inherits it from the matrix.
 */
export function posNavFor(role: Role): readonly NavItem[] {
  return can(role, "admin.access") ? [...POS_NAV, PANEL_LINK] : POS_NAV;
}

/**
 * Panel navigation for `role`. Whoever may not enter the panel never sees its
 * sections, even on an /admin page opened by hand (it shows «Acceso denegado»):
 * they get the till's links instead (D-042). The decision is the policy's, as
 * in posNavFor (D-020, D-036).
 */
export function adminNavFor(role: Role): readonly NavItem[] {
  return can(role, "admin.access") ? ADMIN_NAV : posNavFor(role);
}

/**
 * Name of the /admin frame for `role`: «Administración» for whoever may enter
 * the panel, «Caja» for anyone else, whose links there are the till's (D-042,
 * D-043). Read with the session, like the links, so a cashier never sees the
 * panel's name.
 */
export function adminAreaFor(role: Role): string {
  return can(role, "admin.access") ? "Administración" : "Caja";
}
