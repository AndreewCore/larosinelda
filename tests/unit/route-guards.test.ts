import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Meta-test (ARCHITECTURE: authorisation lives in the DAL, never only in
// proxy.ts): every Route Handler anywhere under src/app (not only /api, so a
// future public route cannot slip in unguarded) must go through handleRoute
// and call a DAL guard, unless it is public on purpose.

const APP_DIR = fileURLToPath(new URL("../../src/app", import.meta.url));

/** Public routes and the reason each needs no session. Keep this list short. */
const PUBLIC_ROUTES: Record<string, string> = {
  "api/auth/login/route.ts": "opens the session; nobody is logged in yet",
  "api/auth/logout/route.ts": "idempotent; must work with a missing or expired session",
  "uploads/[...path]/route.ts":
    "D-022: serves catalogue pictures from public/uploads/, as public as the site that shows them; only in local-dev mode, 404 otherwise",
};

const GUARD_CALL = /\b(requireUser|requireRole|requirePermission)\(/;
const HTTP_METHODS = /export\s+(const|async\s+function|function)\s+(GET|POST|PUT|PATCH|DELETE)\b/g;

/** Every route.ts below `dir`, as paths relative to src/app. */
function routeFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return routeFiles(path);
    return entry.name === "route.ts" ? [relative(APP_DIR, path)] : [];
  });
}

const routes = routeFiles(APP_DIR);

describe("Route Handler guards", () => {
  it("finds the route handlers, including every allow-listed public one", () => {
    expect(routes.length).toBeGreaterThanOrEqual(3);
    // Outside /api too: the walk starts at src/app.
    expect(routes.some((route) => !route.startsWith("api/"))).toBe(true);
    for (const route of Object.keys(PUBLIC_ROUTES)) expect(routes).toContain(route);
  });

  it.each(routes)("%s wraps every method in handleRoute", (route) => {
    const source = readFileSync(join(APP_DIR, route), "utf8");
    const methods = [...source.matchAll(HTTP_METHODS)];
    expect(methods.length).toBeGreaterThan(0);
    for (const [, kind, name] of methods) {
      expect(kind, `${name} must be "export const ${name} = handleRoute(…)"`).toBe("const");
      expect(source).toMatch(new RegExp(`export const ${name} = handleRoute\\(`));
    }
  });

  it.each(routes)("%s calls a DAL guard or is a documented public route", (route) => {
    const source = readFileSync(join(APP_DIR, route), "utf8");
    if (route in PUBLIC_ROUTES) {
      expect(source, `${route} is public; remove it from PUBLIC_ROUTES if it now needs a guard`).not.toMatch(GUARD_CALL);
      return;
    }
    expect(source).toMatch(GUARD_CALL);
    expect(source).toMatch(/from "@\/shared\/auth\/dal"/);
  });
});
