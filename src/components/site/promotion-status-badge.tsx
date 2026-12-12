import { Badge } from "@/components/ui/badge";
import type { PromotionStatus } from "@/modules/promotions/domain/promotion";

const LABEL: Record<PromotionStatus, string> = {
  LIVE: "En el sitio",
  SCHEDULED: "Programada",
  ENDED: "Terminada",
  INACTIVE: "Inactiva",
};

/** Whether the public site shows the promotion now. Brown text on light backgrounds (AA, D-018). */
export function PromotionStatusBadge({ status }: { status: PromotionStatus }) {
  const tone = status === "LIVE" ? "bg-brand-sky text-brand-brown" : status === "SCHEDULED" ? "bg-brand-yellow text-brand-brown" : "border-brand-brown-light bg-muted text-brand-brown";
  return (
    <Badge data-testid="promotion-status" className={tone}>
      {LABEL[status]}
    </Badge>
  );
}
