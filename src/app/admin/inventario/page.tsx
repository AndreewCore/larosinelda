import Link from "next/link";
import { Suspense } from "react";
import { Plus } from "lucide-react";
import { StatusBadge } from "@/components/catalog/status-badge";
import { LowStockAlert } from "@/components/inventory/low-stock-alert";
import { StockBadge } from "@/components/inventory/stock-badge";
import { AccessDenied } from "@/components/staff/access-denied";
import { PageBanner } from "@/components/staff/page-banner";
import { PageSkeleton } from "@/components/staff/page-skeleton";
import { Button } from "@/components/ui/button";
import { formatQuantity } from "@/modules/inventory/domain/supply";
import { getPageAccess } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";

export const metadata = { title: "Inventario · La Rosinelda" };

/** /admin/inventario — every supply with its stock, minimum and alerts (administrators). */
export default function InventoryPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <InventoryAdmin />
    </Suspense>
  );
}

/** Reads the supplies from the database on every request (stock changes show at once). */
async function InventoryAdmin() {
  const { user, allowed } = await getPageAccess(["ADMIN"], "/admin/inventario");
  if (!allowed) return <AccessDenied user={user} area="el inventario" />;
  const inventory = getContainer().inventory;
  const [supplies, low] = await Promise.all([inventory.listSupplies(), inventory.lowStock()]);

  return (
    <>
      <PageBanner title="Inventario">{supplies.length} insumos. Cada ingreso queda en el historial del insumo.</PageBanner>
      <LowStockAlert supplies={low} />
      <div className="mb-6">
        <Button asChild size="lg">
          <Link href="/admin/inventario/nuevo">
            <Plus aria-hidden />
            Nuevo insumo
          </Link>
        </Button>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {supplies.map((s) => (
          <li key={s.id} data-testid="supply-row" data-supply={s.name} className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4">
            <div className="flex items-start justify-between gap-2">
              <Link
                href={`/admin/inventario/${s.id}`}
                className="font-semibold text-brand-brown underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                {s.name}
              </Link>
              {s.active ? <StockBadge supply={s} /> : <StatusBadge active={false} />}
            </div>
            <p className="text-2xl font-bold tabular-nums" data-testid="supply-stock">
              {formatQuantity(s.stockQty, s.unit)}
            </p>
            <p className="text-sm text-muted-foreground">Mínimo: {formatQuantity(s.minStock, s.unit)}</p>
          </li>
        ))}
      </ul>
    </>
  );
}
