import { z } from "zod";
import { PASSWORD_MAX_LENGTH, passwordLengthProblem } from "@/modules/auth/domain/password-rules";
import { ROLES } from "@/modules/auth/domain/roles";
import { LoginSchema } from "./login.dto";

/** A person's name as shown in the staff frame: NFC, trimmed, 1–80 characters. */
const name = z
  .string()
  .max(200)
  .transform((value) => value.normalize("NFC").trim())
  .pipe(z.string().min(1, { error: "Escribe el nombre." }).max(80, { error: "El nombre puede tener como máximo 80 caracteres." }));

const role = z.enum(ROLES, { error: "Elige un rol válido." });

/** A new password under the rules of D-043 (length only). */
const newPassword = z
  .string({ error: "Escribe la nueva contraseña." })
  // Generous cap before counting code points, so a huge body is refused cheaply.
  .max(PASSWORD_MAX_LENGTH * 4, { error: `La contraseña puede tener como máximo ${PASSWORD_MAX_LENGTH} caracteres.` })
  .superRefine((value, ctx) => {
    const problem = passwordLengthProblem(value);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  });

/** POST /api/users: the server generates the temporary password, so none travels in. */
export const CreateUserSchema = z.strictObject({ name, email: LoginSchema.shape.email, role });
export type CreateUserInput = z.output<typeof CreateUserSchema>;

/** PATCH /api/users/[id]: name, role or active state. The e-mail is not editable. */
export const UpdateUserSchema = z
  .strictObject({ name: name.optional(), role: role.optional(), active: z.boolean().optional() })
  .refine((value) => value.name !== undefined || value.role !== undefined || value.active !== undefined, {
    error: "No hay cambios que guardar.",
  });
export type UpdateUserInput = z.output<typeof UpdateUserSchema>;

/**
 * PUT /api/account/password. `currentPassword` is required unless the user is
 * replacing a temporary password right after logging in with it.
 */
export const ChangePasswordSchema = z
  .strictObject({
    currentPassword: z.string().max(256).optional(),
    newPassword,
    confirmPassword: z.string().max(PASSWORD_MAX_LENGTH * 4),
  })
  .refine((value) => value.newPassword === value.confirmPassword, {
    path: ["confirmPassword"],
    error: "Las contraseñas no coinciden.",
  });
export type ChangePasswordInput = z.output<typeof ChangePasswordSchema>;
