import { AlertTriangle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { isLowStock } from "@/modules/inventory/domain/supply";

/** "Stock bajo" pill for supplies at or below their minimum. Brown on yellow (AA, D-018; never white on yellow). */
export function StockBadge({ supply }: { supply: { stockQty: number; minStock: number; active: boolean } }) {
  if (!isLowStock(supply)) return null;
  return (
    <Badge className="gap-1 bg-brand-yellow text-brand-brown" data-testid="low-stock-badge">
      <AlertTriangle className="size-3.5" aria-hidden />
      Stock bajo
    </Badge>
  );
}
