import { defineConfig, devices } from "@playwright/test";
import { E2E_USERS } from "./e2e/support/users";

const PORT = Number(process.env.E2E_PORT ?? 3100);
/** When E2E_BASE_URL is set (e.g. the Vercel production URL) no local server is started. */
const externalBaseUrl = process.env.E2E_BASE_URL;

/** Local e2e runs on their own database file, never the development one (D-019). */
const e2eEnv = {
  TURSO_DATABASE_URL: "file:data/e2e.db",
  // Defined but empty, so a token in .env.local never sends e2e uploads to a real Blob store.
  BLOB_READ_WRITE_TOKEN: "",
  SEED_ADMIN_EMAIL: E2E_USERS.admin.email,
  SEED_ADMIN_PASSWORD: E2E_USERS.admin.password,
  SEED_CASHIER_EMAIL: E2E_USERS.cashier.email,
  SEED_CASHIER_PASSWORD: E2E_USERS.cashier.password,
};

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: externalBaseUrl ?? `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: externalBaseUrl
    ? undefined
    : {
        command: `pnpm e2e:db && pnpm build && pnpm start -p ${PORT}`,
        env: e2eEnv,
        url: `http://localhost:${PORT}`,
        reuseExistingServer: !process.env.CI,
        timeout: 240_000,
      },
});
