import { can } from "@/modules/auth/domain/policy";
import type { Role } from "@/modules/auth/domain/roles";
import type { NavItem } from "./staff-nav";

// Only sections that exist; each phase adds its own link (no placeholder screens).
export const ADMIN_NAV: readonly NavItem[] = [
  { href: "/admin", label: "Panel", exact: true },
  { href: "/admin/catalogo", label: "Catálogo" },
  { href: "/admin/inventario", label: "Inventario" },
  { href: "/admin/facturas", label: "Facturas" },
  { href: "/admin/sitio", label: "Sitio" },
  { href: "/admin/promociones", label: "Promociones" },
  { href: "/admin/ajustes", label: "Ajustes" },
  { href: "/pos", label: "Caja" },
];

/** The till's own sections, the same for every role. */
export const POS_NAV: readonly NavItem[] = [
  { href: "/pos", label: "Caja", exact: true },
  { href: "/pos/facturas", label: "Facturas" },
];

const PANEL_LINK: NavItem = { href: "/admin", label: "Panel" };

/**
 * Till navigation for `role`. Whoever may enter the panel also gets a way
 * back to it (D-036); the decision is the policy's (D-020), never a role
 * comparison here, so a future role inherits it from the matrix.
 */
export function posNavFor(role: Role): readonly NavItem[] {
  return can(role, "admin.access") ? [...POS_NAV, PANEL_LINK] : POS_NAV;
}
