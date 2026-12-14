import { randomInt } from "node:crypto";
import { generateTemporaryPassword } from "@/modules/auth/domain/temporary-password";

/** Temporary password from the operating system's CSPRNG (uniform per character). */
export const cryptoTemporaryPassword = (): string => generateTemporaryPassword((max) => randomInt(max));
