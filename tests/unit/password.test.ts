import { describe, expect, it } from "vitest";
import { ScryptPasswordHasher } from "@/modules/auth/infrastructure/scrypt-password-hasher";
import { sessionTokens } from "@/modules/auth/infrastructure/session-tokens";

// Small N keeps the unit suite fast; production uses the default parameters.
const fast = new ScryptPasswordHasher({ N: 2 ** 10, r: 8, p: 1, keyLength: 32, saltLength: 16 });
const KEY = "A".repeat(43);
const SALT = "A".repeat(22);

describe("ScryptPasswordHasher", () => {
  it("verifies the right password and rejects a wrong one", async () => {
    const hash = await fast.hash("helado-de-mora-2026");
    expect(await fast.verify("helado-de-mora-2026", hash)).toBe(true);
    expect(await fast.verify("helado-de-mora-2027", hash)).toBe(false);
    expect(await fast.verify("", hash)).toBe(false);
  });

  it("stores parameters and a random salt, never the password", async () => {
    const [a, b] = await Promise.all([fast.hash("misma-clave"), fast.hash("misma-clave")]);
    expect(a).toMatch(/^scrypt\$1024\$8\$1\$[\w-]+\$[\w-]+$/);
    expect(a).not.toBe(b);
    expect(a).not.toContain("misma-clave");
  });

  it("verifies with the parameters stored in the hash", async () => {
    const hash = await fast.hash("clave");
    expect(await new ScryptPasswordHasher().verify("clave", hash)).toBe(true);
  });

  it("default parameters produce a verifiable hash", async () => {
    const hasher = new ScryptPasswordHasher();
    const hash = await hasher.hash("clave-por-defecto");
    expect(hash.startsWith("scrypt$32768$8$1$")).toBe(true);
    expect(await hasher.verify("clave-por-defecto", hash)).toBe(true);
  });

  it.each([
    ["plain text", "plain-text"],
    ["missing key", `scrypt$1024$8$1$${SALT}`],
    ["other algorithm", `bcrypt$1024$8$1$${SALT}$${KEY}`],
    ["N not a power of two", `scrypt$1000$8$1$${SALT}$${KEY}`],
    ["N too large", `scrypt$${2 ** 22}$8$1$${SALT}$${KEY}`],
    ["salt too short", `scrypt$1024$8$1$AAAA$${KEY}`],
  ])("rejects a stored hash with %s without throwing", async (_label, stored) => {
    await expect(fast.verify("x", stored)).resolves.toBe(false);
  });
});

describe("sessionTokens", () => {
  it("generates unique, well-formed 256-bit base64url tokens", () => {
    const tokens = new Set(Array.from({ length: 100 }, () => sessionTokens.generate()));
    expect(tokens.size).toBe(100);
    for (const token of tokens) expect(sessionTokens.isWellFormed(token)).toBe(true);
  });

  it("hashes to the 64-char lower-case hex stored in the sessions table", () => {
    const token = sessionTokens.generate();
    expect(sessionTokens.hash(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(sessionTokens.hash(token)).toBe(sessionTokens.hash(token));
    expect(sessionTokens.hash(token)).not.toBe(sessionTokens.hash(sessionTokens.generate()));
  });

  it("rejects tokens of the wrong shape", () => {
    for (const bad of ["", "abc", "x".repeat(44), `${"a".repeat(42)}=`, `${"a".repeat(42)}.`]) {
      expect(sessionTokens.isWellFormed(bad)).toBe(false);
    }
  });
});
