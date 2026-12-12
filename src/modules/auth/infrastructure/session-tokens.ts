import { createHash, randomBytes } from "node:crypto";
import type { SessionTokens } from "@/modules/auth/application/ports";

/** 32 random bytes → 43 base64url characters. */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/**
 * Opaque session tokens: 256 bits from the CSPRNG. Only their SHA-256 is
 * stored, so a leaked sessions table cannot be replayed as cookies. A fast
 * hash is enough here because the input is high-entropy, unlike a password.
 */
export const sessionTokens: SessionTokens = {
  generate: () => randomBytes(32).toString("base64url"),
  hash: (token) => createHash("sha256").update(token, "utf8").digest("hex"),
  isWellFormed: (token) => TOKEN_PATTERN.test(token),
};
