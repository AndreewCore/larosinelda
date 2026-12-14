import QRCode from "qrcode";
import { turnNumber, turnQrText } from "@/modules/billing/domain/invoice";

/**
 * The ticket's demo turn QR (annex, D-044), drawn on the server as one SVG
 * path in currentColor, so it follows the ticket's ink on screen and prints
 * black on the 80 mm ticket.
 */
export function TurnQr({ invoiceNumber }: { invoiceNumber: string }) {
  const turn = turnNumber(invoiceNumber);
  const { modules } = QRCode.create(turnQrText(invoiceNumber), { errorCorrectionLevel: "M" });
  const size = modules.size;
  const quiet = 2;
  let path = "";
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (modules.get(y, x)) path += `M${x + quiet} ${y + quiet}h1v1h-1z`;
    }
  }
  const box = size + quiet * 2;
  return (
    <section aria-label="Turno" data-testid="ticket-turn" className="flex flex-col items-center gap-1 border-t border-dashed border-border pt-3 text-center">
      <p className="text-base font-bold">
        Turno N.º <span data-testid="ticket-turn-number">{turn}</span>
      </p>
      <svg
        data-testid="ticket-turn-qr"
        role="img"
        aria-label={`Código QR de demostración del turno ${turn}`}
        viewBox={`0 0 ${box} ${box}`}
        shapeRendering="crispEdges"
        className="invoice-ticket-qr size-32"
      >
        <path d={path} fill="currentColor" />
      </svg>
      <p className="text-xs">QR de demostración: no es un cobro ni un comprobante tributario.</p>
    </section>
  );
}
