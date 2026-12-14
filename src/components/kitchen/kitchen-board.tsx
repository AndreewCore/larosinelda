"use client";

import { ArrowRight, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { callApi } from "@/components/staff/api-client";
import { cn } from "@/lib/utils";
import { turnNumber } from "@/modules/billing/domain/invoice";
import type { KitchenOrder } from "@/modules/kitchen/application/kitchen-service";
import { DELIVERED_SHOWN, KITCHEN_LABEL, nextKitchenStatus, type KitchenStatus } from "@/modules/kitchen/domain/kitchen";

/** How often the screen reads the orders again: no websockets, a plain refresh (D-047). */
const REFRESH_MS = 5000;

const time = new Intl.DateTimeFormat("es-EC", { hour: "2-digit", minute: "2-digit", timeZone: "America/Guayaquil" });

/** Text of the button that moves an order to `next`. */
const ACTION: Record<KitchenStatus, string> = { PREPARING: "", READY: "Marcar listo", DELIVERED: "Marcar entregado" };

/** Column accent: red while it is being made, yellow when ready, plain once delivered. */
const COLUMN_CLASS: Record<KitchenStatus, string> = {
  PREPARING: "border-brand-red",
  READY: "border-brand-yellow bg-[color-mix(in_srgb,var(--brand-yellow)_18%,var(--brand-white))]",
  DELIVERED: "border-border",
};

/** One order card: turn, time, lines and, unless delivered, the big button that advances it. */
function OrderCard({ order, busy, onAdvance }: { order: KitchenOrder; busy: boolean; onAdvance: (order: KitchenOrder) => void }) {
  const turn = order.invoiceNumber ? turnNumber(order.invoiceNumber) : "—";
  const next = nextKitchenStatus(order.status);
  return (
    <li data-testid="kitchen-order" data-sale={order.saleId} data-status={order.status} className="rounded-2xl border border-border bg-card p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-xl font-extrabold">
          Turno N.º <span data-testid="kitchen-turn">{turn}</span>
        </h3>
        <time className="text-sm text-muted-foreground tabular-nums" dateTime={new Date(order.createdAt).toISOString()}>
          {time.format(order.createdAt)}
        </time>
      </div>
      <ul className="mt-2 space-y-1">
        {order.items.map((item, i) => (
          <li key={i} className="flex gap-2 break-words">
            <span className="font-bold tabular-nums">{item.quantity}×</span>
            <span className="min-w-0">{item.name}</span>
          </li>
        ))}
      </ul>
      {next ? (
        <button
          type="button"
          onClick={() => onAdvance(order)}
          disabled={busy}
          className={cn(
            "mt-3 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-4 text-base font-bold focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-60",
            next === "READY" ? "bg-brand-red text-brand-white" : "bg-brand-brown text-brand-white",
          )}
          data-testid="kitchen-advance"
        >
          {busy ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <ArrowRight className="size-5" aria-hidden />}
          {ACTION[next]}
          <span className="sr-only"> (turno {turn})</span>
        </button>
      ) : null}
    </li>
  );
}

/**
 * The kitchen screen (D-047): three columns that stack on phones. Refreshes
 * itself with router.refresh() every 5 s; a tap moves an order one step, and a
 * 409 (someone else moved it first) only refreshes the board.
 */
export function KitchenBoard({ orders }: { orders: KitchenOrder[] }) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const timer = setInterval(() => router.refresh(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [router]);

  /** Sends the next state; whatever the answer, the board is read again. */
  async function advance(order: KitchenOrder) {
    const next = nextKitchenStatus(order.status);
    if (!next) return;
    setBusyId(order.saleId);
    setMessage(null);
    const result = await callApi(`/api/kitchen/${order.saleId}`, { method: "PATCH", json: { status: next } });
    setBusyId(null);
    if (!result.ok) setMessage(result.message);
    router.refresh();
  }

  const columns: { status: KitchenStatus; title: string }[] = [
    { status: "PREPARING", title: KITCHEN_LABEL.PREPARING },
    { status: "READY", title: KITCHEN_LABEL.READY },
    { status: "DELIVERED", title: `${KITCHEN_LABEL.DELIVERED} (últimas ${DELIVERED_SHOWN})` },
  ];
  return (
    <div data-testid="kitchen-board">
      <p role="status" className="mb-3 min-h-6 text-sm font-medium" data-testid="kitchen-message">
        {message}
      </p>
      <div className="grid gap-4 lg:grid-cols-3">
        {columns.map(({ status, title }) => {
          const list = orders.filter((o) => o.status === status);
          // Delivered newest first; open columns keep the queue order (oldest first).
          if (status === "DELIVERED") list.reverse();
          return (
            <section key={status} aria-labelledby={`kitchen-${status}`} data-testid={`kitchen-column-${status}`} className={cn("min-w-0 rounded-2xl border-2 p-4", COLUMN_CLASS[status])}>
              <h2 id={`kitchen-${status}`} className="mb-3 flex items-center justify-between text-lg font-bold">
                {title}
                <span className="rounded-full bg-brand-beige px-2.5 text-sm tabular-nums">{list.length}</span>
              </h2>
              {list.length === 0 ? (
                <p className="text-sm text-muted-foreground">Sin pedidos.</p>
              ) : (
                <ul className="space-y-3">
                  {list.map((o) => (
                    <OrderCard key={o.saleId} order={o} busy={busyId === o.saleId} onAdvance={advance} />
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
