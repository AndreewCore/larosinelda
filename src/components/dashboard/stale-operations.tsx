import { dateTime, money } from "@/components/billing/format";
import type { StaleOperation } from "@/modules/dashboard/application/ports";
import { METHOD_LABEL } from "@/modules/sales/domain/payment";
import { CloseOperationButton } from "./close-operation-button";

/**
 * Checkout operations left PROCESSING after their lease expired (T8, D-028):
 * the request died before confirming. They never re-run; an administrator
 * closes each one as interrupted.
 */
export function StaleOperations({ operations }: { operations: StaleOperation[] }) {
  return (
    <section aria-labelledby="stale-title" className="rounded-2xl border border-border bg-card p-5" data-testid="stale-operations">
      <h2 id="stale-title" className="text-lg font-semibold">
        Cobros interrumpidos
      </h2>
      {operations.length === 0 ? (
        <p className="mt-1 text-muted-foreground" data-testid="stale-empty">
          No hay cobros pendientes de cerrar.
        </p>
      ) : (
        <>
          <p className="mt-1 mb-4 text-sm text-muted-foreground">
            Estos cobros quedaron a medias y su plazo ya venció. No se registró venta ni se realizó ningún cobro. Ciérralos para que no queden abiertos.
          </p>
          <ul className="space-y-4">
            {operations.map((op) => (
              <li key={op.id} className="grid gap-3 border-t border-border pt-4 md:grid-cols-[1fr_auto] md:items-start" data-testid="stale-operation" data-operation={op.id}>
                <div className="min-w-0 text-sm">
                  <p className="font-semibold">
                    Cobro #{op.id} · {op.cashierName}
                  </p>
                  <p className="text-muted-foreground">
                    Iniciado {dateTime.format(op.createdAt)} · plazo vencido {dateTime.format(op.leaseExpiresAtMs)}
                  </p>
                  <p className="text-muted-foreground">
                    {op.lastAttempt
                      ? `Último intento: ${METHOD_LABEL[op.lastAttempt.method]} por ${money(op.lastAttempt.amountCents)} (${op.lastAttempt.status})`
                      : "Sin intento de pago registrado"}
                  </p>
                </div>
                <CloseOperationButton operationId={op.id} />
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
