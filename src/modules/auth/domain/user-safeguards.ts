import type { Role } from "./roles";

/**
 * Safeguards of user management (D-043), pure so they are tested on their own.
 * The service evaluates them inside the unit of work that writes, with the
 * count read in that same transaction (D-019), so two administrators
 * deactivating each other at once cannot leave the shop without one.
 */
export type ManagedUser = { readonly id: number; readonly role: Role; readonly active: boolean };

export type SafeguardViolation = "SELF_DEACTIVATION" | "SELF_ROLE_CHANGE" | "SELF_PASSWORD_RESET" | "LAST_ACTIVE_ADMIN";

/** Spanish message of each violation, for the 409 body. */
export const SAFEGUARD_MESSAGE: Record<SafeguardViolation, string> = {
  SELF_DEACTIVATION: "No puedes desactivar tu propia cuenta.",
  SELF_ROLE_CHANGE: "No puedes cambiar tu propio rol.",
  SELF_PASSWORD_RESET: "Para cambiar tu contraseña usa «Mi cuenta».",
  LAST_ACTIVE_ADMIN: "Debe quedar al menos un administrador activo.",
};

/** Whether `user` counts as an active administrator. */
function isActiveAdmin(user: ManagedUser): boolean {
  return user.active && user.role === "ADMIN";
}

/**
 * Why `actorId` may not deactivate `target`, or null. `otherActiveAdmins` is
 * the number of active administrators other than the target.
 */
export function deactivationViolation(actorId: number, target: ManagedUser, otherActiveAdmins: number): SafeguardViolation | null {
  if (target.id === actorId) return "SELF_DEACTIVATION";
  if (isActiveAdmin(target) && otherActiveAdmins < 1) return "LAST_ACTIVE_ADMIN";
  return null;
}

/** Why `actorId` may not give `target` the role `nextRole`, or null (same counting as deactivation). */
export function roleChangeViolation(
  actorId: number,
  target: ManagedUser,
  nextRole: Role,
  otherActiveAdmins: number,
): SafeguardViolation | null {
  if (nextRole === target.role) return null;
  if (target.id === actorId) return "SELF_ROLE_CHANGE";
  if (isActiveAdmin(target) && nextRole !== "ADMIN" && otherActiveAdmins < 1) return "LAST_ACTIVE_ADMIN";
  return null;
}

/**
 * Why `actorId` may not reset `target`'s password, or null. Resetting oneself
 * would close one's own session and lock one out of the panel; «Mi cuenta» is
 * the way to change one's own password.
 */
export function passwordResetViolation(actorId: number, target: ManagedUser): SafeguardViolation | null {
  return target.id === actorId ? "SELF_PASSWORD_RESET" : null;
}
