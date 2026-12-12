import type { DashboardRepository, StaleOperation } from "@/modules/dashboard/application/ports";
import { completeMethodTotals, TOP_PRODUCTS_LIMIT, type MethodTotal, type TopProduct } from "@/modules/dashboard/domain/metrics";
import { shopDayOf, shopDayWindow } from "@/shared/domain/shop-calendar";
import type { Supply } from "@/modules/inventory/application/ports";
import type { CheckoutResponse } from "@/modules/sales/application/checkout-service";
import type { OperationRow } from "@/modules/sales/application/ports";
import type { DbExecutor } from "@/shared/db/client";
import { ConflictError, NotFoundError } from "@/shared/errors";

export type DashboardServiceDeps = {
  db: DbExecutor;
  repository: (executor: DbExecutor) => DashboardRepository;
  /** The phase-3 low-stock alert (M5), reused as is. */
  lowStock: () => Promise<Supply[]>;
  /** CheckoutService.recover(): the same takeover the POS uses (T8). */
  recover: (operationId: number) => Promise<CheckoutResponse>;
  findOperation: (operationId: number) => Promise<OperationRow | null>;
};

/** Everything the panel shows for one shop day (M6). */
export type DaySummary = {
  day: string;
  isToday: boolean;
  sales: { salesCount: number; totalCents: number; voidedCount: number };
  methods: MethodTotal[];
  topByUnits: TopProduct[];
  topByRevenue: TopProduct[];
  lowStock: Supply[];
};

/** What closing an interrupted operation answers. */
export type InterruptResult = { operationId: number; state: "FAILED"; code: "INTERRUPTED"; generation: number; message: string };

/** Plain-language result of the close: nothing ran again and nothing was charged (T8, T13). */
export const INTERRUPT_MESSAGE =
  "Cobro cerrado como interrumpido. No se registró ninguna venta ni se realizó ningún cobro; si el cliente aún quiere su pedido, cóbralo de nuevo.";

/** Stale operations listed at most, oldest first; more than this means something else is wrong. */
const STALE_LIST_LIMIT = 50;

/**
 * Panel use cases (M6) and the admin side of recovery (T8, D-028). Reads are
 * SQL aggregates over COMPLETED sales; closing an operation delegates to
 * CheckoutService.recover() and never re-executes it.
 */
export class DashboardService {
  constructor(private readonly deps: DashboardServiceDeps) {}

  private get reader(): DashboardRepository {
    return this.deps.repository(this.deps.db);
  }

  /** The shop day (Ecuador) of "now" by the database clock. */
  async today(): Promise<string> {
    return shopDayOf(await this.reader.now());
  }

  /** The day's figures; `day` defaults to today. `day` must already be a valid `yyyy-mm-dd`. */
  async summary(day?: string): Promise<DaySummary> {
    const today = await this.today();
    const target = day ?? today;
    const window = shopDayWindow(target);
    const reader = this.reader;
    const [sales, methods, topByUnits, topByRevenue, lowStock] = await Promise.all([
      reader.salesSummary(window),
      reader.methodTotals(window),
      reader.topProducts(window, "units", TOP_PRODUCTS_LIMIT),
      reader.topProducts(window, "revenue", TOP_PRODUCTS_LIMIT),
      this.deps.lowStock(),
    ]);
    return { day: target, isToday: target === today, sales, methods: completeMethodTotals(methods), topByUnits, topByRevenue, lowStock };
  }

  /** PROCESSING operations with an expired lease, waiting for an administrator. */
  async staleOperations(): Promise<StaleOperation[]> {
    return this.reader.staleOperations(STALE_LIST_LIMIT);
  }

  /**
   * «Cerrar como interrumpida»: takes the operation over (generation + 1) and
   * closes it FAILED/INTERRUPTED. A live lease is 409 LEASE_ACTIVE and an
   * operation that already ended is 409 OPERATION_ALREADY_CLOSED; neither writes.
   */
  async closeInterrupted(operationId: number): Promise<InterruptResult> {
    const op = await this.deps.findOperation(operationId);
    if (!op) throw new NotFoundError("La operación de cobro no existe.");
    if (op.state !== "PROCESSING") throw alreadyClosed(op.state);

    const response = await this.deps.recover(operationId);
    const code = "error" in response.body ? response.body.error.code : null;
    if (code === "IN_PROGRESS") {
      throw new ConflictError("LEASE_ACTIVE", "Este cobro aún está en curso (su plazo no ha vencido). No se puede cerrar todavía.");
    }
    const after = await this.deps.findOperation(operationId);
    // Another request may have finished it between the read and the takeover: report what it is, not success.
    if (code !== "INTERRUPTED" || !after) throw alreadyClosed(after?.state ?? op.state);
    return { operationId, state: "FAILED", code: "INTERRUPTED", generation: after.generation, message: INTERRUPT_MESSAGE };
  }
}

/** 409 for an operation that is no longer PROCESSING. */
function alreadyClosed(state: string): ConflictError {
  return new ConflictError("OPERATION_ALREADY_CLOSED", `Este cobro ya estaba cerrado (${state}). No se hizo ningún cambio.`);
}
