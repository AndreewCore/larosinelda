import { describe, expect, it } from "vitest";
import { ChangePasswordSchema, CreateUserSchema, UpdateUserSchema } from "@/modules/auth/application/users.dto";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, passwordLengthProblem } from "@/modules/auth/domain/password-rules";
import {
  TEMPORARY_PASSWORD_ALPHABET,
  TEMPORARY_PASSWORD_LENGTH,
  generateTemporaryPassword,
} from "@/modules/auth/domain/temporary-password";
import {
  deactivationViolation,
  passwordResetViolation,
  roleChangeViolation,
  type ManagedUser,
} from "@/modules/auth/domain/user-safeguards";
import { cryptoTemporaryPassword } from "@/modules/auth/infrastructure/crypto-temporary-password";
import { AuthSecretConfigError, assertAuthSecretConfigured, resolveAuthSecret } from "@/shared/auth/auth-secret";

describe("password rules (D-043)", () => {
  it("RBVA: 9 characters rejected, 10 accepted, 128 accepted, 129 rejected", () => {
    expect(passwordLengthProblem("a".repeat(9))).toMatch(/al menos 10/);
    expect(passwordLengthProblem("a".repeat(10))).toBeNull();
    expect(passwordLengthProblem("a".repeat(128))).toBeNull();
    expect(passwordLengthProblem("a".repeat(129))).toMatch(/como máximo 128/);
    expect([PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH]).toEqual([10, 128]);
  });

  it("has no composition rules and counts characters as a person does", () => {
    expect(passwordLengthProblem("helado de mora")).toBeNull();
    expect(passwordLengthProblem("ñandúñandú")).toBeNull(); // 10 letters, 12 UTF-16 units
    expect(passwordLengthProblem("🍦".repeat(9))).not.toBeNull(); // 9 characters, 18 UTF-16 units
  });

  it("the change-password schema applies the same bounds and needs a matching confirmation", () => {
    const parse = (newPassword: string, confirmPassword = newPassword) => ChangePasswordSchema.safeParse({ newPassword, confirmPassword });
    expect(parse("a".repeat(9)).success).toBe(false);
    expect(parse("a".repeat(10)).success).toBe(true);
    expect(parse("a".repeat(128)).success).toBe(true);
    expect(parse("a".repeat(129)).success).toBe(false);
    const mismatch = parse("helado-de-mora", "helado-de-fresa");
    expect(mismatch.success).toBe(false);
    expect(mismatch.error?.issues[0].path).toEqual(["confirmPassword"]);
    expect(ChangePasswordSchema.safeParse({ newPassword: "a".repeat(10), confirmPassword: "a".repeat(10), extra: 1 }).success).toBe(false);
  });
});

describe("temporary passwords (D-043)", () => {
  it("has 14 characters from an alphabet without ambiguous ones", () => {
    expect(TEMPORARY_PASSWORD_LENGTH).toBeGreaterThanOrEqual(12);
    for (const ambiguous of "0Oo1lIi") expect(TEMPORARY_PASSWORD_ALPHABET).not.toContain(ambiguous);
    expect(new Set(TEMPORARY_PASSWORD_ALPHABET).size).toBe(TEMPORARY_PASSWORD_ALPHABET.length);
  });

  it("maps each random index to the alphabet (deterministic source)", () => {
    let i = 0;
    const password = generateTemporaryPassword(() => i++ % TEMPORARY_PASSWORD_ALPHABET.length);
    expect(password).toBe(TEMPORARY_PASSWORD_ALPHABET.slice(0, TEMPORARY_PASSWORD_LENGTH));
  });

  it("the CSPRNG source gives valid, different passwords that pass the password rules", () => {
    const samples = Array.from({ length: 200 }, cryptoTemporaryPassword);
    for (const sample of samples) {
      expect(sample).toMatch(new RegExp(`^[${TEMPORARY_PASSWORD_ALPHABET}]{${TEMPORARY_PASSWORD_LENGTH}}$`));
      expect(passwordLengthProblem(sample)).toBeNull();
    }
    expect(new Set(samples).size).toBe(samples.length);
  });
});

describe("user safeguards (D-043)", () => {
  const ACTOR = 1;
  const admin = (id: number, active = true): ManagedUser => ({ id, role: "ADMIN", active });
  const cashier = (id: number, active = true): ManagedUser => ({ id, role: "CASHIER", active });

  it("nobody deactivates themselves", () => {
    expect(deactivationViolation(ACTOR, admin(ACTOR), 3)).toBe("SELF_DEACTIVATION");
  });

  it("the last active administrator cannot be deactivated; with another one left they can", () => {
    expect(deactivationViolation(ACTOR, admin(2), 0)).toBe("LAST_ACTIVE_ADMIN");
    expect(deactivationViolation(ACTOR, admin(2), 1)).toBeNull();
    expect(deactivationViolation(ACTOR, cashier(2), 0)).toBeNull();
    expect(deactivationViolation(ACTOR, admin(2, false), 0)).toBeNull();
  });

  it("nobody changes their own role, but saving the same role is no change", () => {
    expect(roleChangeViolation(ACTOR, admin(ACTOR), "CASHIER", 5)).toBe("SELF_ROLE_CHANGE");
    expect(roleChangeViolation(ACTOR, admin(ACTOR), "ADMIN", 0)).toBeNull();
  });

  it("demoting the last active administrator is refused; promoting a cashier is fine", () => {
    expect(roleChangeViolation(ACTOR, admin(2), "CASHIER", 0)).toBe("LAST_ACTIVE_ADMIN");
    expect(roleChangeViolation(ACTOR, admin(2), "CASHIER", 1)).toBeNull();
    expect(roleChangeViolation(ACTOR, admin(2, false), "CASHIER", 0)).toBeNull();
    expect(roleChangeViolation(ACTOR, cashier(2), "ADMIN", 0)).toBeNull();
  });

  it("an administrator resets others' passwords, not their own", () => {
    expect(passwordResetViolation(ACTOR, admin(ACTOR))).toBe("SELF_PASSWORD_RESET");
    expect(passwordResetViolation(ACTOR, cashier(2))).toBeNull();
  });
});

describe("user DTOs (D-043)", () => {
  it("create: normalises e-mail and name, rejects unknown fields and a password sent by the client", () => {
    expect(CreateUserSchema.parse({ name: "  Ana  ", email: " Ana@Rosinelda.TEST ", role: "CASHIER" })).toEqual({
      name: "Ana",
      email: "ana@rosinelda.test",
      role: "CASHIER",
    });
    expect(CreateUserSchema.safeParse({ name: "Ana", email: "ana@rosinelda.test", role: "CASHIER", password: "x" }).success).toBe(false);
    expect(CreateUserSchema.safeParse({ name: "   ", email: "ana@rosinelda.test", role: "CASHIER" }).success).toBe(false);
    expect(CreateUserSchema.safeParse({ name: "Ana", email: "ana@rosinelda.test", role: "OWNER" }).success).toBe(false);
  });

  it("update: the e-mail is not editable and an empty patch is refused", () => {
    expect(UpdateUserSchema.safeParse({ email: "otro@rosinelda.test" }).success).toBe(false);
    expect(UpdateUserSchema.safeParse({}).success).toBe(false);
    expect(UpdateUserSchema.parse({ active: false })).toEqual({ active: false });
  });
});

describe("AUTH_SECRET (D-043)", () => {
  const good = "s".repeat(32);

  it("on Vercel production a missing or short secret stops the instance, naming the variable only", () => {
    expect(() => assertAuthSecretConfigured({ VERCEL_ENV: "production" })).toThrow(AuthSecretConfigError);
    expect(() => assertAuthSecretConfigured({ VERCEL_ENV: "production", AUTH_SECRET: "s".repeat(31) })).toThrow(/at least 32/);
    expect(() => assertAuthSecretConfigured({ VERCEL_ENV: "production", AUTH_SECRET: good })).not.toThrow();
    try {
      assertAuthSecretConfigured({ VERCEL_ENV: "production", AUTH_SECRET: "corto" });
    } catch (error) {
      expect((error as Error).message).not.toContain("corto");
    }
  });

  it("never falls back to a default in production; elsewhere uses one random secret per process", () => {
    expect(() => resolveAuthSecret({ VERCEL_ENV: "production" })).toThrow(AuthSecretConfigError);
    expect(resolveAuthSecret({ VERCEL_ENV: "production", AUTH_SECRET: good })).toBe(good);
    const local = resolveAuthSecret({});
    expect(Buffer.isBuffer(local) && local.length).toBe(32);
    expect(resolveAuthSecret({ VERCEL_ENV: "preview" })).toBe(local);
    expect(() => assertAuthSecretConfigured({ VERCEL_ENV: "preview" })).not.toThrow();
  });
});
