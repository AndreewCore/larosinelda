import { z } from "zod";
import { MAX_IVA_RATE_BP, MIN_IVA_RATE_BP } from "@/modules/settings/domain/iva";

/** PUT /api/settings body. The rate travels in basis points; the UI converts from a percentage. */
export const UpdateSettingsSchema = z.strictObject({
  ivaRateBp: z
    .int({ error: "El IVA debe expresarse en puntos básicos enteros." })
    .min(MIN_IVA_RATE_BP, { error: "El IVA no puede ser negativo." })
    .max(MAX_IVA_RATE_BP, { error: "El IVA no puede superar el 100 %." }),
  /** Version the form loaded; a newer one means another change happened meanwhile. */
  expectedVersion: z.int().positive(),
});
export type UpdateSettingsInput = z.output<typeof UpdateSettingsSchema>;
