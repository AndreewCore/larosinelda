/**
 * Throwaway demo accounts seeded into the e2e database file only
 * (data/e2e.db). Override with E2E_*_PASSWORD to test other values.
 */
export const E2E_USERS = {
  admin: { email: "admin@rosinelda.test", password: process.env.E2E_ADMIN_PASSWORD ?? "e2e-admin-pass", name: "Administración" },
  cashier: { email: "cajero@rosinelda.test", password: process.env.E2E_CASHIER_PASSWORD ?? "e2e-cashier-pass", name: "Caja" },
} as const;
