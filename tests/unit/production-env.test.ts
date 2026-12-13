import { describe, expect, it } from "vitest";
import { productionEnvProblems } from "../../scripts/lib/production-env";

const SECRET_A = "prod-admin-Xy9-secreta";
const SECRET_B = "prod-caja-Qw7-secreta";
const complete = {
  TURSO_DATABASE_URL: "libsql://example-db.example.turso.io",
  TURSO_AUTH_TOKEN: "token-value-never-printed",
  // Deliberately not shaped like a real Blob token, so secret scanners never flag the fixture.
  BLOB_READ_WRITE_TOKEN: "fake-blob-token-for-tests",
  BLOB_STORE_ID: "store_abc123",
  SEED_ADMIN_EMAIL: "admin@rosinelda.test",
  SEED_ADMIN_PASSWORD: SECRET_A,
  SEED_CASHIER_EMAIL: "cajero@rosinelda.test",
  SEED_CASHIER_PASSWORD: SECRET_B,
};
const devPasswords = new Set(["dev-admin-123", "dev-caja-123"]);

/** Every problem joined, to assert no value ever leaks into a message. */
const text = (problems: string[]) => problems.join("\n");

describe("productionEnvProblems (D-033)", () => {
  it("accepts a complete production environment", () => {
    expect(productionEnvProblems("seed", complete, devPasswords)).toEqual([]);
    expect(productionEnvProblems("migrate", complete, devPasswords)).toEqual([]);
  });

  it("names each missing variable, and migrate needs only the database ones", () => {
    for (const name of Object.keys(complete)) {
      const env = { ...complete, [name]: " " };
      expect(productionEnvProblems("seed", env, devPasswords)).toContain(`${name} is missing or empty`);
    }
    expect(productionEnvProblems("migrate", { TURSO_DATABASE_URL: complete.TURSO_DATABASE_URL }, devPasswords)).toEqual([
      "TURSO_AUTH_TOKEN is missing or empty",
    ]);
  });

  it("refuses a local file: URL, an invalid store id and reused or shared passwords, without printing values", () => {
    const env = {
      ...complete,
      TURSO_DATABASE_URL: "file:data/local.db",
      BLOB_STORE_ID: "no válido!",
      SEED_ADMIN_PASSWORD: "dev-admin-123",
      SEED_CASHIER_PASSWORD: "dev-admin-123",
    };
    const problems = productionEnvProblems("seed", env, devPasswords);
    expect(problems).toEqual([
      "TURSO_DATABASE_URL must be a remote Turso URL (libsql://…)",
      "BLOB_STORE_ID is not a valid Blob store id",
      "SEED_ADMIN_PASSWORD must differ from the development and e2e passwords",
      "SEED_CASHIER_PASSWORD must differ from the development and e2e passwords",
      "SEED_ADMIN_PASSWORD and SEED_CASHIER_PASSWORD must differ",
    ]);
    for (const value of [...Object.values(complete), ...Object.values(env)]) {
      if (!/^[A-Z_]+$/.test(value)) expect(text(problems)).not.toContain(value);
    }
  });
});
