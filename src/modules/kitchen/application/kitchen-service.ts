import { canAdvance, DELIVERED_SHOWN, type KitchenStatus } from "@/modules/kitchen/domain/kitchen";
import { shopDayOf, shopDayWindow } from "@/shared/domain/shop-calendar";
import type { DbExecutor } from "@/shared/db/client";
import { ConflictError, NotFoundError, ValidationError } from "@/shared/errors";

/** One order as the kitchen screen shows it. */
export type KitchenOrder = {
  saleId: number;
  invoiceNumber: string | null;
  status: KitchenStatus;
  createdAt: number;
  items: { name: string; quantity: number }[];
};

export interface KitchenRepository {
  /** The database clock, in ms: "today" follows the same clock as the sales. */
  now(): Promise<number>;
  /** COMPLETED sales of the window with their lines; voided sales never reach the kitchen. */
  orders(fromMs: number, toMs: number, deliveredLimit: number): Promise<KitchenOrder[]>;
  /** The sale's kitchen status, or null if it does not exist or was voided. */
  status(saleId: number): Promise<KitchenStatus | null>;
  /** Sets `to` only if the status is still `from`; returns rows updated (0 or 1). */
  advance(saleId: number, from: KitchenStatus, to: KitchenStatus): Promise<number>;
}

/** The kitchen screen's use cases (D-047). */
export class KitchenService {
  constructor(private readonly deps: { db: DbExecutor; repository: (executor: DbExecutor) => KitchenRepository }) {}

  /** Today's (Ecuador) orders: all in preparation and ready, plus the last delivered ones. */
  async today(): Promise<KitchenOrder[]> {
    const repo = this.deps.repository(this.deps.db);
    const { fromMs, toMs } = shopDayWindow(shopDayOf(await repo.now()));
    return repo.orders(fromMs, toMs, DELIVERED_SHOWN);
  }

  /**
   * Moves an order one step forward. The UPDATE is conditional on the status
   * read, so two simultaneous taps cannot skip a step: the second gets 409.
   */
  async advance(saleId: number, to: KitchenStatus): Promise<{ saleId: number; status: KitchenStatus }> {
    const repo = this.deps.repository(this.deps.db);
    const from = await repo.status(saleId);
    if (from === null) throw new NotFoundError("El pedido no existe o fue anulado.");
    if (!canAdvance(from, to)) {
      if (from === to || canAdvance(to, from) || from === "DELIVERED") throw changed();
      throw new ValidationError([{ path: "status", message: "Solo se puede avanzar un paso: en preparación → listo → entregado." }]);
    }
    if ((await repo.advance(saleId, from, to)) !== 1) throw changed();
    return { saleId, status: to };
  }
}

const changed = () => new ConflictError("KITCHEN_STATUS_CHANGED", "Otra persona ya movió este pedido. La pantalla se actualizará.");
