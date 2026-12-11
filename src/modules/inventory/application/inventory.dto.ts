import { z } from "zod";
import { MAX_QUANTITY, SUPPLY_UNITS } from "@/modules/inventory/domain/supply";
import { normalizeName } from "@/shared/text";

/**
 * Inventory request bodies (T3). Strict objects: unknown fields are rejected,
 * never ignored. Quantities are integers in the supply's base unit (g, ml,
 * unit); fractions such as 2.5 g are refused rather than rounded.
 */

const name = z
  .string({ error: "Ingresa un nombre." })
  .max(200)
  .transform(normalizeName)
  .pipe(z.string().min(1, { error: "Ingresa un nombre." }).max(80, { error: "Máximo 80 caracteres." }));

/** Integer quantity in base units; `min` is 0 for stock levels and 1 for movements and recipes. */
const quantity = (min: 0 | 1) =>
  z
    .int({ error: "La cantidad debe ser un número entero de la unidad base (g, ml o unidades)." })
    .min(min, { error: min === 0 ? "La cantidad no puede ser negativa." : "La cantidad debe ser mayor que cero." })
    .max(MAX_QUANTITY, { error: `La cantidad máxima es ${MAX_QUANTITY.toLocaleString("en-US")}.` });

const id = z.int().positive();

export const CreateSupplySchema = z.strictObject({
  name,
  unit: z.enum(SUPPLY_UNITS, { error: "Elige la unidad: g, ml o unidad." }),
  minStock: quantity(0),
  /** Opening stock, recorded as an INITIAL movement; 0 or absent records nothing. */
  initialQty: quantity(0).optional(),
  active: z.boolean().optional(),
});
export type CreateSupplyInput = z.output<typeof CreateSupplySchema>;

export const UpdateSupplySchema = z
  .strictObject({
    /** Version the editor loaded; a different current version means someone else changed it. */
    expectedVersion: z.int().positive(),
    name: name.optional(),
    minStock: quantity(0).optional(),
    active: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 1, { error: "No hay cambios que guardar." });
export type UpdateSupplyInput = z.output<typeof UpdateSupplySchema>;

export const StockEntrySchema = z.strictObject({
  /**
   * `last_movement_seq` the form loaded: a stale page or a double submit gets
   * 409 instead of adding the same delivery twice.
   */
  expectedSeq: z.int().min(0),
  quantity: quantity(1),
  reason: z
    .string({ error: "Indica el motivo del ingreso." })
    .max(400)
    .transform(normalizeName)
    .pipe(z.string().min(3, { error: "Indica el motivo del ingreso (mínimo 3 caracteres)." }).max(200, { error: "Máximo 200 caracteres." })),
});
export type StockEntryInput = z.output<typeof StockEntrySchema>;

/** Most lines a recipe can have; the richest product of the shop uses 8. */
export const MAX_RECIPE_LINES = 20;

export const RecipeSchema = z.strictObject({
  /** Product version the editor loaded; saving the recipe bumps it (D-011). */
  expectedVersion: z.int().positive(),
  items: z
    .array(z.strictObject({ supplyId: id, quantity: quantity(1) }))
    .max(MAX_RECIPE_LINES, { error: `Una receta admite hasta ${MAX_RECIPE_LINES} insumos.` })
    .refine((items) => new Set(items.map((i) => i.supplyId)).size === items.length, {
      error: "Cada insumo puede aparecer una sola vez en la receta.",
    }),
});
export type RecipeInput = z.output<typeof RecipeSchema>;

/** `?limit=` of the movement history. */
export const MovementLimitSchema = z.coerce.number().int().min(1).max(200).default(50);
