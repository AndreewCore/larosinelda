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

export const POS_NAV: readonly NavItem[] = [
  { href: "/pos", label: "Caja", exact: true },
  { href: "/pos/facturas", label: "Facturas" },
];
