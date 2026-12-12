import { z } from "zod";
import { VOID_REASON_MAX, VOID_REASON_MIN, parseInvoiceNumberQuery } from "@/modules/billing/domain/invoice";
import { shopDayStartMs } from "@/shared/domain/shop-calendar";
import { INVOICE_STATUSES, PAYMENT_METHODS } from "@/db/schema/enums";
import { normalizeName } from "@/shared/text";

/**
 * Billing inputs (T3). The void body is a strict object: unknown fields are
 * rejected. The list filters come from the query string, so every field is
 * text and blank means "not filtered".
 */

export const VoidInvoiceSchema = z.strictObject({
  reason: z
    .string({ error: "Indica el motivo de la anulación." })
    .max(VOID_REASON_MAX * 2)
    .transform(normalizeName)
    .pipe(
      z
        .string()
        .min(VOID_REASON_MIN, { error: `El motivo debe tener al menos ${VOID_REASON_MIN} caracteres.` })
        .max(VOID_REASON_MAX, { error: `El motivo admite como máximo ${VOID_REASON_MAX} caracteres.` }),
    ),
});
export type VoidInvoiceInput = z.output<typeof VoidInvoiceSchema>;

/** Blank query values count as absent. */
const blankToUndefined = (value: unknown) => (typeof value === "string" && value.trim() === "" ? undefined : value);

const day = z.preprocess(
  blankToUndefined,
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
);

export const InvoiceListQuerySchema = z
  .object({
    page: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(100_000).default(1)),
    from: day,
    to: day,
    status: z.preprocess(blankToUndefined, z.enum(INVOICE_STATUSES, { error: "Estado desconocido." }).optional()),
    method: z.preprocess(blankToUndefined, z.enum(PAYMENT_METHODS, { error: "Forma de pago desconocida." }).optional()),
    number: z.preprocess(
      blankToUndefined,
      z
        .string()
        .max(40)
        .transform((text, ctx) => {
          const value = parseInvoiceNumberQuery(text);
          if (value === null) {
            ctx.addIssue({ code: "custom", message: "Escribe el número de factura (p. ej. 001-001-000000042 o 42)." });
            return z.NEVER;
          }
          return value;
        })
        .optional(),
    ),
  })
  .refine((q) => q.from === undefined || q.to === undefined || q.from <= q.to, {
    error: "La fecha inicial no puede ser posterior a la final.",
    path: ["to"],
  });
export type InvoiceListQuery = z.output<typeof InvoiceListQuerySchema>;

/** Reads the list filters from URL search params (only the first value of each key counts). */
export function invoiceQueryFromParams(params: URLSearchParams | Record<string, string | string[] | undefined>): Record<string, string | undefined> {
  const keys = ["page", "from", "to", "status", "method", "number"] as const;
  const get = (key: string): string | undefined => {
    if (params instanceof URLSearchParams) return params.get(key) ?? undefined;
    const value = params[key];
    return Array.isArray(value) ? value[0] : value;
  };
  return Object.fromEntries(keys.map((key) => [key, get(key)]));
}
