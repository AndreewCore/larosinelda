import { z } from "zod";
import { TEST_CARD_IDS } from "@/db/schema/enums";
import { MAX_ORDER_LINES } from "@/modules/sales/application/limits";
import { MAX_LINE_QUANTITY } from "@/modules/sales/domain/normalize";
import { TRANSFER_REFERENCE } from "@/modules/sales/domain/payment";

const cents = z.number().int().min(0).max(100_000_000);
const id = z.number().int().positive();

/** Idempotency-Key header: 8–128 visible ASCII characters (mirrors the CHECK on checkout_operations). */
export const idempotencyKeySchema = z
  .string({ error: "Falta la cabecera Idempotency-Key." })
  .regex(/^[\x21-\x7e]{8,128}$/, "Idempotency-Key debe tener entre 8 y 128 caracteres visibles.");

const paymentSchema = z.discriminatedUnion("method", [
  z.strictObject({ method: z.literal("CASH"), tenderedCents: cents }),
  z.strictObject({ method: z.literal("TEST_CARD"), testCardId: z.enum(TEST_CARD_IDS) }),
  z.strictObject({
    method: z.literal("TRANSFER"),
    reference: z
      .string()
      .max(40)
      .refine((r) => TRANSFER_REFERENCE.test(r.trim().toUpperCase().replace(/\s+/g, "")), "La referencia tiene de 6 a 20 letras o números."),
  }),
]);

const customerSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("FINAL_CONSUMER") }),
  z
    .strictObject({
      type: z.literal("IDENTIFIED"),
      idType: z.enum(["CEDULA", "RUC"]),
      idNumber: z.string().max(20),
      name: z.string().max(120).refine((n) => n.trim().length > 0, "Escribe el nombre del cliente."),
    })
    .refine((c) => c.idNumber.replace(/\D/g, "").length === (c.idType === "CEDULA" ? 10 : 13), {
      message: "La cédula tiene 10 dígitos y el RUC 13.",
      path: ["idNumber"],
    }),
]);

const discountSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("NONE") }),
  z.strictObject({ type: z.literal("PERCENT"), bp: z.number().int().min(0).max(10_000) }),
  z.strictObject({ type: z.literal("AMOUNT"), cents }),
]);

/**
 * POST /api/sales/checkout body. Strict: a field foreign to the chosen method
 * is rejected, not ignored (ARCHITECTURE §7). Cash must cover the total the
 * cashier saw; if the price moved, the quote mismatch is reported instead.
 */
export const checkoutRequestSchema = z
  .strictObject({
    lines: z
      .array(z.strictObject({ productId: id, quantity: z.number().int().min(1).max(MAX_LINE_QUANTITY) }))
      .min(1, "El carrito está vacío.")
      .max(MAX_ORDER_LINES * 3),
    discount: discountSchema.optional(),
    customer: customerSchema.optional(),
    payment: paymentSchema,
    expectedTotalCents: cents,
  })
  .refine((r) => new Set(r.lines.map((l) => l.productId)).size <= MAX_ORDER_LINES, {
    message: `Máximo ${MAX_ORDER_LINES} productos distintos por venta.`,
    path: ["lines"],
  })
  .refine((r) => r.payment.method !== "CASH" || r.payment.tenderedCents >= r.expectedTotalCents, {
    message: "El efectivo recibido no cubre el total.",
    path: ["payment", "tenderedCents"],
  });

export type CheckoutRequestInput = z.infer<typeof checkoutRequestSchema>;
