import { BrandLogo } from "@/components/brand/brand-logo";
import type { InvoiceDetail } from "@/modules/billing/application/ports";
import { METHOD_LABEL, TEST_CARDS } from "@/modules/sales/domain/payment";
import { formatIvaPercent } from "@/modules/settings/domain/iva";
import { customerLabel, dateTime, money } from "./format";
import { TurnQr } from "./turn-qr";

/**
 * The invoice as an 80 mm ticket (D-029). Every value comes from the invoice,
 * sale-line and payment snapshots, never from today's catalogue (T12). On
 * screen it is a card; in print it is the only thing on the page, in black on
 * white so a thermal or laser printer renders it legibly.
 */
export function InvoiceTicket({ invoice }: { invoice: InvoiceDetail }) {
  const testCard = invoice.payment.testCardId ? TEST_CARDS[invoice.payment.testCardId] : null;
  return (
    <article
      aria-labelledby="ticket-number"
      data-testid="invoice-ticket"
      className="invoice-ticket relative mx-auto w-full max-w-sm rounded-xl border border-border bg-card p-5 font-mono text-sm text-brand-brown shadow-sm"
    >
      <header className="flex flex-col items-center gap-1 border-b border-dashed border-border pb-3 text-center">
        <BrandLogo width={88} className="invoice-ticket-logo" />
        <p className="text-xs">Heladería · frutería · cafetería</p>
        <p className="text-xs">Factura interna · sin validez tributaria</p>
      </header>

      <dl className="space-y-0.5 border-b border-dashed border-border py-3">
        <div className="flex justify-between gap-2">
          <dt>Factura</dt>
          <dd id="ticket-number" className="font-bold" data-testid="ticket-number">
            {invoice.number}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>Fecha</dt>
          <dd>{dateTime.format(invoice.issuedAt)}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>Cajero</dt>
          <dd>{invoice.cashierName}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>Cliente</dt>
          <dd className="text-right" data-testid="ticket-customer">
            {customerLabel(invoice)}
          </dd>
        </div>
        {invoice.customerIdNumber ? (
          <div className="flex justify-between gap-2">
            <dt>{invoice.customerIdType === "RUC" ? "RUC" : "Cédula"}</dt>
            <dd>{invoice.customerIdNumber}</dd>
          </div>
        ) : null}
      </dl>

      <table className="w-full border-b border-dashed border-border text-left">
        <caption className="sr-only">Detalle de la factura</caption>
        <thead>
          <tr className="text-xs">
            <th scope="col" className="py-1 font-semibold">Cant. · Producto</th>
            <th scope="col" className="py-1 text-right font-semibold">Total</th>
          </tr>
        </thead>
        <tbody>
          {invoice.lines.map((line) => (
            <tr key={line.id} data-testid="ticket-line" className="align-top">
              <td className="py-1 pr-2">
                {line.quantity} × {line.productName}
                <span className="block text-xs">
                  {money(line.unitPriceCents)} c/u{line.lineDiscountCents > 0 ? ` · desc. −${money(line.lineDiscountCents)}` : ""}
                </span>
              </td>
              <td className="py-1 text-right whitespace-nowrap tabular-nums">{money(line.lineTotalCents)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <dl className="space-y-0.5 border-b border-dashed border-border py-3 tabular-nums">
        <TicketRow label="Subtotal" value={money(invoice.subtotalCents)} testId="ticket-subtotal" />
        <TicketRow label="Descuento" value={`−${money(invoice.discountCents)}`} testId="ticket-discount" />
        <TicketRow label={`IVA ${formatIvaPercent(invoice.ivaRateBp)} %`} value={money(invoice.ivaCents)} testId="ticket-iva" />
        <div className="flex justify-between gap-2 pt-1 text-base font-bold">
          <dt>Total</dt>
          <dd data-testid="ticket-total">{money(invoice.totalCents)}</dd>
        </div>
      </dl>

      <dl className="space-y-0.5 py-3">
        <TicketRow label="Forma de pago" value={METHOD_LABEL[invoice.paymentMethod]} testId="ticket-method" />
        {invoice.payment.tenderedCents !== null ? <TicketRow label="Recibido" value={money(invoice.payment.tenderedCents)} /> : null}
        {invoice.payment.changeCents !== null ? <TicketRow label="Vuelto" value={money(invoice.payment.changeCents)} /> : null}
        {testCard ? <TicketRow label="Tarjeta" value={testCard.label} /> : null}
        {invoice.payment.transferReference ? <TicketRow label="Referencia" value={invoice.payment.transferReference} /> : null}
        <p className="pt-1 text-xs">Pago simulado: no se realizó ningún cobro real.</p>
      </dl>

      {invoice.voided ? (
        <section aria-label="Anulación" data-testid="ticket-voided" className="rounded-lg border-2 border-brand-red p-3 text-brand-brown">
          <p className="text-center text-lg font-bold tracking-widest text-brand-red">ANULADA</p>
          <dl className="mt-1 space-y-0.5 text-xs">
            <div>
              <dt className="inline font-semibold">Motivo: </dt>
              <dd className="inline" data-testid="ticket-void-reason">
                {invoice.voided.reason}
              </dd>
            </div>
            <div>
              <dt className="inline font-semibold">Anuló: </dt>
              <dd className="inline">{invoice.voided.byName}</dd>
            </div>
            <div>
              <dt className="inline font-semibold">Fecha: </dt>
              <dd className="inline">{dateTime.format(invoice.voided.at)}</dd>
            </div>
          </dl>
          <p className="mt-1 text-xs">La anulación devolvió los insumos al inventario; no hubo cobro que devolver.</p>
        </section>
      ) : (
        <p className="text-center text-xs">¡Gracias por tu visita!</p>
      )}

      <TurnQr invoiceNumber={invoice.number} />
    </article>
  );
}

function TicketRow({ label, value, testId }: { label: string; value: string; testId?: string }) {
  return (
    <div className="flex justify-between gap-2">
      <dt>{label}</dt>
      <dd data-testid={testId} className="text-right">
        {value}
      </dd>
    </div>
  );
}
