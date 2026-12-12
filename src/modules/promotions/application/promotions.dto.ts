import { z } from "zod";
import { shopDayStartMs } from "@/modules/billing/domain/invoice";
import { PROMOTION_DESCRIPTION_MAX, PROMOTION_TITLE_MAX } from "@/modules/promotions/domain/promotion";
import { normalizeName } from "@/shared/text";

/** Promotion request bodies (T3). Strict: unknown fields are rejected, never ignored. */

const title = z
  .string({ error: "Ingresa un título." })
  .max(400)
  .transform(normalizeName)
  .pipe(z.string().min(1, { error: "Ingresa un título." }).max(PROMOTION_TITLE_MAX, { error: `Máximo ${PROMOTION_TITLE_MAX} caracteres.` }));

/** Blank becomes null so the column never stores "". */
const description = z
  .string()
  .max(2000)
  .transform((v) => (v.trim() === "" ? null : v.trim()))
  .pipe(z.string().max(PROMOTION_DESCRIPTION_MAX, { error: `Máximo ${PROMOTION_DESCRIPTION_MAX} caracteres.` }).nullable())
  .nullable();

/** An Ecuador day `yyyy-mm-dd`; blank or null = no limit. */
const day = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? null : value),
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
    .nullable(),
);

/** Ownership of the URL (our ImageStorage) is checked by the use case. */
const imageUrl = z.string().min(1).max(1000).nullable();

const fields = {
  title,
  description: description.optional(),
  imageUrl: imageUrl.optional(),
  startsOn: day.optional(),
  endsOn: day.optional(),
  active: z.boolean().optional(),
  sortOrder: z.int().min(0).max(999).optional(),
};

/** `yyyy-mm-dd` strings compare in calendar order. */
const windowInOrder = (v: { startsOn?: string | null; endsOn?: string | null }) => !v.startsOn || !v.endsOn || v.endsOn >= v.startsOn;
const windowError = { error: "La fecha de fin no puede ser anterior a la de inicio.", path: ["endsOn"] };

export const CreatePromotionSchema = z.strictObject(fields).refine(windowInOrder, windowError);
export type CreatePromotionInput = z.output<typeof CreatePromotionSchema>;

export const UpdatePromotionSchema = z
  .strictObject({
    /** `updatedAt` the editor loaded; a different one means someone else changed the promotion. */
    expectedUpdatedAt: z.int().positive(),
    ...fields,
    title: title.optional(),
  })
  .refine((v) => Object.keys(v).length > 1, { error: "No hay cambios que guardar." })
  .refine(windowInOrder, windowError);
export type UpdatePromotionInput = z.output<typeof UpdatePromotionSchema>;
