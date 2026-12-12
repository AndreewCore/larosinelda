import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";
import type { PasswordHasher } from "@/modules/auth/application/ports";

/** Promise wrapper around the callback form of `crypto.scrypt`. */
function scryptAsync(password: string, salt: Buffer, keyLength: number, options: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password, salt, keyLength, options, (error, key) => (error ? reject(error) : resolve(key))),
  );
}

export type ScryptParams = { N: number; r: number; p: number; keyLength: number; saltLength: number };

/** N = 2^15, r = 8, p = 1: 32 MiB per hash, ~tens of ms; affordable on a serverless login. */
export const DEFAULT_SCRYPT_PARAMS: ScryptParams = { N: 2 ** 15, r: 8, p: 1, keyLength: 32, saltLength: 16 };

// Upper bound for parameters read back from a stored hash, so a corrupted row
// cannot make verification allocate unbounded memory.
const MAX_N = 2 ** 20;

/**
 * Password hashing with scrypt from `node:crypto`. Stored format:
 * `scrypt$N$r$p$<salt base64url>$<key base64url>`, so parameters can be raised
 * later without invalidating existing hashes.
 */
export class ScryptPasswordHasher implements PasswordHasher {
  constructor(private readonly params: ScryptParams = DEFAULT_SCRYPT_PARAMS) {}

  async hash(password: string): Promise<string> {
    const { N, r, p, keyLength, saltLength } = this.params;
    const salt = randomBytes(saltLength);
    const key = await scryptAsync(password, salt, keyLength, { N, r, p, maxmem: memoryFor(N, r) });
    return ["scrypt", N, r, p, salt.toString("base64url"), key.toString("base64url")].join("$");
  }

  async verify(password: string, storedHash: string): Promise<boolean> {
    const parsed = parse(storedHash);
    if (!parsed) return false;
    const { N, r, p, salt, key } = parsed;
    const candidate = await scryptAsync(password, salt, key.length, { N, r, p, maxmem: memoryFor(N, r) });
    return timingSafeEqual(candidate, key);
  }
}

/** Memory scrypt needs (128·N·r bytes) plus headroom, as Node's `maxmem` limit. */
function memoryFor(N: number, r: number): number {
  return 128 * N * r * 2;
}

/** Parses a stored hash; null when it is not a well-formed scrypt hash. */
function parse(stored: string) {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return null;
  const [N, r, p] = parts.slice(1, 4).map(Number);
  const salt = Buffer.from(parts[4], "base64url");
  const key = Buffer.from(parts[5], "base64url");
  const valid =
    [N, r, p].every(Number.isSafeInteger) &&
    N > 1 && N <= MAX_N && (N & (N - 1)) === 0 &&
    r >= 1 && r <= 32 && p >= 1 && p <= 16 &&
    salt.length >= 8 && key.length >= 16 && key.length <= 64;
  return valid ? { N, r, p, salt, key } : null;
}
