import { createHmac, hkdfSync } from "node:crypto";
import type { AttemptKeyer, AttemptKeyKind } from "@/modules/auth/application/ports";

/** HKDF context: a key of its own for login attempts, so AUTH_SECRET can serve other uses later. */
const HKDF_INFO = "rosinelda/login-attempts/v1";

/**
 * Keys of the login rate limit (D-043): HMAC-SHA-256 of `<kind>:<value>`
 * under a key derived from the server secret. Unlike a plain SHA-256, a
 * leaked `login_attempts` table cannot be turned back into IPs or e-mails by
 * hashing the small space of candidates without the secret (R7).
 */
export class HmacAttemptKeyer implements AttemptKeyer {
  private readonly hmacKey: Buffer;

  constructor(secret: string | Uint8Array) {
    this.hmacKey = Buffer.from(hkdfSync("sha256", secret, "", HKDF_INFO, 32));
  }

  key(kind: AttemptKeyKind, value: string): string {
    return createHmac("sha256", this.hmacKey).update(`${kind}:${value}`, "utf8").digest("hex");
  }
}
