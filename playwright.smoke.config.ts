import { defineConfig, devices } from "@playwright/test";

/**
 * Smoke against a deployed URL (`pnpm smoke`, D-033). Never in CI and never
 * starts a server. Read-only except the staff sessions it opens and closes;
 * the full test sale runs only with SMOKE_SALE=1. Traces, screenshots and the
 * HTML report are off because they would keep the typed passwords on disk.
 */
const baseURL = process.env.PLAYWRIGHT_BASE_URL;
if (!baseURL) throw new Error("PLAYWRIGHT_BASE_URL is required (e.g. https://<project>.vercel.app)");

export default defineConfig({
  testDir: "./smoke",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: { baseURL, trace: "off", screenshot: "off", video: "off" },
  projects: [{ name: "desktop", use: { ...devices["Desktop Chrome"] } }],
});
