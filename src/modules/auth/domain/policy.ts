import type { Role } from "./roles";

/**
 * Every protected action in the system, across all phases, so the matrix is
 * reviewed once and tested in full (M7: the cashier sells and consults; only
 * the administrator edits catalogue, prices, inventory or voids invoices).
 */
export const ACTIONS = [
  "admin.access",
  "pos.access",
  "catalog.read",
  "catalog.manage",
  "inventory.read",
  "inventory.manage",
  "sales.checkout",
  "sales.read",
  "invoices.read",
  "invoices.print",
  "invoices.void",
  "dashboard.read",
  "settings.manage",
  "site.manage",
  "operations.recover",
  "users.manage",
  "kitchen.manage",
] as const;
export type Action = (typeof ACTIONS)[number];

const CASHIER_ACTIONS: ReadonlySet<Action> = new Set<Action>([
  "pos.access",
  "catalog.read",
  "inventory.read",
  "sales.checkout",
  "sales.read",
  "invoices.read",
  "invoices.print",
  "kitchen.manage",
]);

const PERMISSIONS: Record<Role, ReadonlySet<Action>> = {
  ADMIN: new Set(ACTIONS),
  CASHIER: CASHIER_ACTIONS,
};

/** Pure authorisation policy: whether `role` may perform `action`. */
export function can(role: Role, action: Action): boolean {
  return PERMISSIONS[role].has(action);
}

/** Actions a role may perform, in the canonical order of `ACTIONS`. */
export function allowedActions(role: Role): Action[] {
  return ACTIONS.filter((action) => can(role, action));
}

/** Spanish description of each action, for the staff UI. */
export const ACTION_LABEL: Record<Action, string> = {
  "admin.access": "Entrar al panel de administración",
  "pos.access": "Entrar a la caja",
  "catalog.read": "Consultar el catálogo",
  "catalog.manage": "Crear, editar y desactivar productos y precios",
  "inventory.read": "Consultar el inventario",
  "inventory.manage": "Registrar ingresos, ajustes y recetas",
  "sales.checkout": "Cobrar ventas",
  "sales.read": "Consultar ventas",
  "invoices.read": "Consultar facturas",
  "invoices.print": "Imprimir facturas",
  "invoices.void": "Anular facturas",
  "dashboard.read": "Ver el panel de indicadores",
  "settings.manage": "Configurar el IVA",
  "site.manage": "Editar el sitio promocional",
  "operations.recover": "Cerrar cobros interrumpidos",
  "users.manage": "Crear usuarios, cambiar su rol, desactivarlos y restablecer su contraseña",
  "kitchen.manage": "Ver la pantalla de cocina y avanzar los pedidos",
};
