import { z } from "zod";

/**
 * Login request. Strict: unknown fields are rejected. The e-mail is
 * normalised (NFC, trimmed, lower-case) so it matches how users are stored.
 */
export const LoginSchema = z.strictObject({
  email: z
    .string()
    .max(254)
    .transform((value) => value.normalize("NFC").trim().toLowerCase())
    .pipe(z.email({ message: "Correo no válido." })),
  password: z.string().min(1, { message: "Ingresa tu contraseña." }).max(256),
  /** Optional page to return to after login (validated against the role). */
  next: z.string().max(200).optional(),
});

export type LoginInput = z.output<typeof LoginSchema>;
