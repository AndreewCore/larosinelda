import { z } from "zod";
import { shopDayStartMs } from "@/modules/billing/domain/invoice";

/** `?day=yyyy-mm-dd` (Ecuador); blank or absent means today. */
export const DashboardQuerySchema = z.strictObject({
  day: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z
      .string()
      .refine((value) => {
        try {
          shopDayStartMs(value);
          return true;
        } catch {
          return false;
        }
      }, { error: "Usa una fecha válida (AAAA-MM-DD)." })
      .optional(),
  ),
});
export type DashboardQuery = z.output<typeof DashboardQuerySchema>;

/** Reads the panel query from URL search params (only the first `day` counts; other keys are ignored). */
export function dashboardQueryFromParams(params: URLSearchParams | Record<string, string | string[] | undefined>): { day?: string } {
  const value = params instanceof URLSearchParams ? (params.get("day") ?? undefined) : params.day;
  return { day: Array.isArray(value) ? value[0] : value };
}
