import { Badge } from "@/components/ui/badge";
import type { InvoiceStatus } from "@/modules/billing/application/ports";
import { STATUS_LABEL } from "./format";

/** Issued or voided. Voided uses the brand red as text on its light tint (never white on a light colour). */
export function InvoiceStatusBadge({ status }: { status: InvoiceStatus }) {
  return (
    <Badge variant={status === "VOIDED" ? "destructive" : "secondary"} data-testid="invoice-status" data-status={status}>
      {STATUS_LABEL[status]}
    </Badge>
  );
}
