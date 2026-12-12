import { z } from "zod";
import { MAX_PRICE_CENTS } from "@/modules/catalog/domain/product";
import { normalizeName } from "@/shared/text";

/**
 * Catalogue request bodies (T3). Strict objects: unknown fields are rejected,
 * never ignored. Money travels as integer cents (R4); the UI converts.
 */

const name = z
  .string({ error: "Ingresa un nombre." })
  .max(200)
  .transform(normalizeName)
  .pipe(z.string().min(1, { error: "Ingresa un nombre." }).max(80, { error: "Máximo 80 caracteres." }));

/** Optional free text; blank becomes null so the column never stores "". */
const description = z
  .string()
  .max(500, { error: "Máximo 500 caracteres." })
  .transform((v) => (v.trim() === "" ? null : v.trim()))
  .nullable();

const priceCents = z
  .int({ error: "El precio debe ser un número entero de centavos." })
  .min(0, { error: "El precio no puede ser negativo." })
  .max(MAX_PRICE_CENTS, { error: "El precio máximo es $1,000.00." });

const id = z.int().positive();

/** Ownership of the URL (it must point into our ImageStorage) is checked by the use case. */
const imageUrl = z.string().min(1).max(1000).nullable();

const sortOrder = z.int().min(0).max(999);

export const CreateProductSchema = z.strictObject({
  name,
  description: description.optional(),
  categoryId: id,
  priceCents,
  imageUrl: imageUrl.optional(),
  active: z.boolean().optional(),
});
export type CreateProductInput = z.output<typeof CreateProductSchema>;

export const UpdateProductSchema = z
  .strictObject({
    /** Version the editor loaded; a different current version means someone else changed it. */
    expectedVersion: z.int().positive(),
    name: name.optional(),
    description: description.optional(),
    categoryId: id.optional(),
    priceCents: priceCents.optional(),
    imageUrl: imageUrl.optional(),
    active: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 1, { error: "No hay cambios que guardar." });
export type UpdateProductInput = z.output<typeof UpdateProductSchema>;

export const CreateCategorySchema = z.strictObject({
  name,
  sortOrder: sortOrder.optional(),
  active: z.boolean().optional(),
});
export type CreateCategoryInput = z.output<typeof CreateCategorySchema>;

export const UpdateCategorySchema = z
  .strictObject({ name: name.optional(), sortOrder: sortOrder.optional(), active: z.boolean().optional() })
  .refine((v) => Object.keys(v).length > 0, { error: "No hay cambios que guardar." });
export type UpdateCategoryInput = z.output<typeof UpdateCategorySchema>;

/** `?scope=` of the product list: what the POS may sell, or everything (administration). */
export const ProductScopeSchema = z.enum(["sellable", "all"]).default("sellable");
export type ProductScope = z.output<typeof ProductScopeSchema>;
