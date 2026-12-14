import { z } from "zod";
import { shopDayStartMs } from "@/shared/domain/shop-calendar";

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
  /** Charts range (D-045): `7d` is the seven days ending on `day`; anything else is the day alone. */
  rango: z.enum(["7d"]).optional().catch(undefined),
});
export type DashboardQuery = z.output<typeof DashboardQuerySchema>;

/** Reads the panel query from URL search params (only the first `day` and `rango` count; other keys are ignored). */
export function dashboardQueryFromParams(params: URLSearchParams | Record<string, string | string[] | undefined>): { day?: string; rango?: string } {
  const first = (key: string) => {
    const value = params instanceof URLSearchParams ? (params.get(key) ?? undefined) : params[key];
    return Array.isArray(value) ? value[0] : value;
  };
  return { day: first("day"), rango: first("rango") };
}
