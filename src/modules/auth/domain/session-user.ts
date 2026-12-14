import type { Role } from "./roles";

/** The narrow identity exposed to the app once a session is verified (never the hash). */
export type SessionUser = {
  readonly id: number;
  readonly email: string;
  readonly name: string;
  readonly role: Role;
  /** The password is temporary: every staff page sends the user to «Elige tu contraseña» (D-043). */
  readonly mustChangePassword: boolean;
};
