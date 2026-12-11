import type { NavItem } from "./staff-nav";

// Only sections that exist; each phase adds its own link (no placeholder screens).
export const ADMIN_NAV: readonly NavItem[] = [
  { href: "/admin", label: "Panel" },
  { href: "/pos", label: "Caja" },
];

export const POS_NAV: readonly NavItem[] = [{ href: "/pos", label: "Caja" }];
