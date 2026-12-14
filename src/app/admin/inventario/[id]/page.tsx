import { notFound } from "next/navigation";
import { Suspense } from "react";
import { StatusBadge } from "@/components/catalog/status-badge";
import { MovementHistory } from "@/components/inventory/movement-history";
import { StockBadge } from "@/components/inventory/stock-badge";
import { StockEntryForm } from "@/components/inventory/stock-entry-form";
import { SupplyForm } from "@/components/inventory/supply-form";
import { SupplyStatusToggle } from "@/components/inventory/supply-status-toggle";
import { AccessDenied } from "@/components/staff/access-denied";
import { PageBanner } from "@/components/staff/page-banner";
import { PageSkeleton } from "@/components/staff/page-skeleton";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatQuantity, isLowStock } from "@/modules/inventory/domain/supply";
import { getPageAccess } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";
import { NotFoundError } from "@/shared/errors";
import { parseIdParam } from "@/shared/http";

export const metadata = { title: "Insumo · La Rosinelda" };

/** How many movements the page shows; the API pages up to 200. */
const HISTORY_LIMIT = 50;

/** /admin/inventario/:id — stock, entries, history and settings of one supply (administrators). */
export default function SupplyPage({ params, searchParams }: PageProps<"/admin/inventario/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <SupplyDetail params={params} searchParams={searchParams} />
    </Suspense>
  );
}

/** Resolves the id inside <Suspense>, checks access and loads the supply with its history. */
async function SupplyDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id: raw } = await params;
  // `?reponer=` from the low-stock alert (D-046): only a positive whole number prefills the entry; anything else is ignored.
  const reponer = (await searchParams).reponer;
  const suggested = typeof reponer === "string" && /^[1-9]\d{0,6}$/.test(reponer) ? Number(reponer) : undefined;
  const { user, allowed } = await getPageAccess(["ADMIN"], `/admin/inventario/${raw}`);
  if (!allowed) return <AccessDenied user={user} area="el inventario" />;
  const { inventory } = getContainer();
  let supply;
  try {
    supply = await inventory.getSupply(parseIdParam(raw));
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
  const movements = await inventory.listMovements(supply.id, HISTORY_LIMIT);

  return (
    <>
      <PageBanner title={supply.name}>
        <span className="inline-flex flex-wrap items-center gap-2">
          Stock actual: <strong data-testid="supply-stock">{formatQuantity(supply.stockQty, supply.unit)}</strong> · mínimo{" "}
          {formatQuantity(supply.minStock, supply.unit)}
          {supply.active ? <StockBadge supply={supply} /> : <StatusBadge active={false} />}
        </span>
      </PageBanner>
      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <Card className="lg:row-span-2">
          <CardHeader>
            <CardTitle>
              <h2>Historial de movimientos</h2>
            </CardTitle>
            <CardDescription>Solo se agregan movimientos; ninguno se edita ni se borra.</CardDescription>
          </CardHeader>
          <CardContent>
            <MovementHistory movements={movements} unit={supply.unit} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Registrar ingreso</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {supply.active ? (
              // key: after an entry the ledger position changes; remounting keeps the form in step with it.
              // The prefill only while still low, so the remount after the entry cannot offer the same delivery twice.
              <StockEntryForm key={supply.lastMovementSeq} supplyId={supply.id} unit={supply.unit} lastMovementSeq={supply.lastMovementSeq} suggested={isLowStock(supply) ? suggested : undefined} />
            ) : (
              <p className="text-muted-foreground">El insumo está desactivado. Actívalo para registrar ingresos.</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Datos del insumo</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            <SupplyForm key={supply.version} supply={supply} />
            <SupplyStatusToggle id={supply.id} version={supply.version} active={supply.active} />
          </CardContent>
        </Card>
      </div>
    </>
  );
}
