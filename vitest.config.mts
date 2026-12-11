import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const src = fileURLToPath(new URL("./src", import.meta.url));

/**
 * Two projects: fast pure unit tests and integration tests that hit a real
 * libSQL database (temp file, migrations applied). Integration runs serially
 * because each suite owns its own database file but shares the process.
 */
export default defineConfig({
  resolve: { alias: { "@": src } },
  test: {
    projects: [
      {
        extends: true,
        test: { name: "unit", include: ["tests/unit/**/*.test.ts"], environment: "node" },
      },
      {
        extends: true,
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts"],
          environment: "node",
          fileParallelism: false,
          testTimeout: 20_000,
        },
      },
    ],
    coverage: { provider: "v8", include: ["src/modules/**", "src/shared/**"] },
  },
});
