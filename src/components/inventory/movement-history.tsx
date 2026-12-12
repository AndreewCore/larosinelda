import type { Movement } from "@/modules/inventory/application/ports";
import { formatQuantity, type SupplyUnit } from "@/modules/inventory/domain/supply";

const TYPE_LABEL: Record<Movement["type"], string> = {
  INITIAL: "Stock inicial",
  IN: "Ingreso",
  ADJUST: "Ajuste",
  SALE_OUT: "Venta",
  VOID_RETURN: "Anulación",
};

const dateTime = new Intl.DateTimeFormat("es-EC", { dateStyle: "short", timeStyle: "short", timeZone: "America/Guayaquil" });

/** Append-only history of a supply, latest first (ordered by ledger position, not by time). */
export function MovementHistory({ movements, unit }: { movements: Movement[]; unit: SupplyUnit }) {
  if (movements.length === 0) return <p className="text-muted-foreground">Todavía no hay movimientos.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-left text-sm" data-testid="movement-history">
        <caption className="sr-only">Historial de movimientos, del más reciente al más antiguo</caption>
        <thead className="border-b border-border text-muted-foreground">
          <tr>
            <th scope="col" className="py-2 pr-3 font-semibold">#</th>
            <th scope="col" className="py-2 pr-3 font-semibold">Fecha</th>
            <th scope="col" className="py-2 pr-3 font-semibold">Tipo</th>
            <th scope="col" className="py-2 pr-3 text-right font-semibold">Cantidad</th>
            <th scope="col" className="py-2 pr-3 text-right font-semibold">Saldo</th>
            <th scope="col" className="py-2 pr-3 font-semibold">Motivo</th>
            <th scope="col" className="py-2 font-semibold">Usuario</th>
          </tr>
        </thead>
        <tbody>
          {movements.map((m) => (
            <tr key={m.id} className="border-b border-border/60" data-testid="movement-row" data-type={m.type}>
              <td className="py-2 pr-3 tabular-nums">{m.supplySeq}</td>
              <td className="py-2 pr-3 whitespace-nowrap">{dateTime.format(m.createdAt)}</td>
              <td className="py-2 pr-3">{TYPE_LABEL[m.type]}</td>
              <td className="py-2 pr-3 text-right font-semibold whitespace-nowrap tabular-nums">
                {m.direction === 1 ? "+" : "−"}
                {formatQuantity(m.quantity, unit)}
              </td>
              <td className="py-2 pr-3 text-right whitespace-nowrap tabular-nums">{formatQuantity(m.balanceAfter, unit)}</td>
              <td className="py-2 pr-3">{m.reason ?? (m.saleId ? `Venta #${m.saleId}` : "—")}</td>
              <td className="py-2">{m.userName ?? "Sistema"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
