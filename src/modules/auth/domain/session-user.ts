import type { Role } from "./roles";

/** The narrow identity exposed to the app once a session is verified (never the hash). */
export type SessionUser = {
  readonly id: number;
  readonly email: string;
  readonly name: string;
  readonly role: Role;
};
