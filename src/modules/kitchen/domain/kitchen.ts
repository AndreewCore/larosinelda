/**
 * Kitchen screen (D-047): the minimal life of an order after checkout. Pure:
 * no Next, Drizzle or Zod.
 */
import { KITCHEN_STATUSES } from "@/db/schema/enums";

export { KITCHEN_STATUSES };
export type KitchenStatus = (typeof KITCHEN_STATUSES)[number];

/** Delivered orders the screen keeps in view, newest first. */
export const DELIVERED_SHOWN = 10;

/** Column titles of the screen, in order. */
export const KITCHEN_LABEL: Record<KitchenStatus, string> = {
  PREPARING: "En preparación",
  READY: "Listo",
  DELIVERED: "Entregado",
};

/**
 * The state after `status`, or null for DELIVERED. Forward only: an order the
 * customer already took cannot go back to the kitchen by a stray tap.
 */
export function nextKitchenStatus(status: KitchenStatus): KitchenStatus | null {
  const index = KITCHEN_STATUSES.indexOf(status);
  return index >= 0 && index < KITCHEN_STATUSES.length - 1 ? KITCHEN_STATUSES[index + 1] : null;
}

/** Whether `to` is exactly the next step after `from` (no skipping, no going back). */
export function canAdvance(from: KitchenStatus, to: KitchenStatus): boolean {
  return nextKitchenStatus(from) === to;
}
