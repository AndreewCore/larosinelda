import { Suspense } from "react";
import { AlertCircle } from "lucide-react";
import { DayMetrics } from "@/components/dashboard/day-metrics";
import { DailyForm } from "@/components/dashboard/daily-form";
import { DayPicker } from "@/components/dashboard/day-picker";
import { SalesChartsSection } from "@/components/dashboard/sales-charts";
import { StaleOperations } from "@/components/dashboard/stale-operations";
import { LowStockAlert } from "@/components/inventory/low-stock-alert";
import { AccessDenied } from "@/components/staff/access-denied";
import { PageBanner } from "@/components/staff/page-banner";
import { PageSkeleton } from "@/components/staff/page-skeleton";
import { SessionOverview } from "@/components/staff/session-overview";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { dashboardQueryFromParams, DashboardQuerySchema } from "@/modules/dashboard/application/dashboard.dto";
import { getPageAccess } from "@/shared/auth/dal";
import { getContainer } from "@/shared/container";

export const metadata = { title: "Panel · La Rosinelda" };

/** /admin — the panel (M6), administrators only. The session read streams in behind <Suspense>. */
export default function AdminPage({ searchParams }: PageProps<"/admin">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AdminHome searchParams={searchParams} />
    </Suspense>
  );
}

/** Verifies session and role against the database, then reads the day's figures fresh. */
async function AdminHome({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { user, allowed } = await getPageAccess(["ADMIN"], "/admin");
  if (!allowed) return <AccessDenied user={user} area="el panel de administración" />;
  const raw = dashboardQueryFromParams(await searchParams);
  const parsed = DashboardQuerySchema.safeParse(raw);
  const { dashboard } = getContainer();

  if (!parsed.success) {
    return (
      <>
        <PageBanner title="Panel de administración">Revisa la fecha.</PageBanner>
        <DayPicker day={raw.day} isToday={false} />
        <Alert variant="destructive" className="mt-4">
          <AlertCircle aria-hidden />
          <AlertDescription data-testid="day-error">{parsed.error.issues.map((i) => i.message).join(" ")}</AlertDescription>
        </Alert>
      </>
    );
  }

  const day = parsed.data.day ?? (await dashboard.today());
  const [summary, stale, charts, dailyForm] = await Promise.all([
    dashboard.summary(day),
    dashboard.staleOperations(),
    dashboard.charts(day, parsed.data.rango === "7d" ? "week" : "day"),
    getContainer().site.dailyForm(),
  ]);
  return (
    <>
      <PageBanner title="Panel de administración">Hola, {user.name}. Ventas completadas del día, más vendidos, stock bajo y cobros por forma de pago.</PageBanner>
      <div className="mb-6">
        <DayPicker day={summary.day} isToday={summary.isToday} />
      </div>
      {/* Charts first (D-045): the most visible part of the panel. */}
      <SalesChartsSection charts={charts} day={summary.day} isToday={summary.isToday} />
      <LowStockAlert supplies={summary.lowStock} />
      <DayMetrics summary={summary} />
      {/* Keyed by the stored values so the uncontrolled fields reset to them after a save. */}
      <DailyForm key={`${dailyForm.daily.productId}-${dailyForm.daily.note}`} {...dailyForm} />
      <div className="my-6">
        <StaleOperations operations={stale} />
      </div>
      <SessionOverview user={user} />
    </>
  );
}
