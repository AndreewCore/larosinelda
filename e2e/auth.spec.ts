import { expect, test, type Page } from "@playwright/test";
import { E2E_USERS } from "./support/users";

// Phase 1 (M7): role access, run on desktop and Pixel 7 (playwright.config.ts).

/** Fills and submits the staff login form. */
async function login(page: Page, user: { email: string; password: string }) {
  await page.goto("/login");
  await page.getByLabel("Correo").fill(user.email);
  await page.getByLabel("Contraseña").fill(user.password);
  await page.getByRole("button", { name: "Ingresar" }).click();
}

// The visible logo: the staff frame has one in the sidebar and one in the phone top bar, one of them hidden (D-042).
const logo = (page: Page) => page.getByTestId("brand-logo").filter({ visible: true }).first();

test("the login page shows the brand logo with its accessible name", async ({ page }) => {
  await page.goto("/login");
  await expect(logo(page)).toBeVisible();
  await expect(page.getByRole("img", { name: /La Rosinelda/ }).first()).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Ingreso del personal" })).toBeVisible();
});

test("admin logs in, lands on /admin with the brand layout, and logs out", async ({ page }) => {
  await login(page, E2E_USERS.admin);
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole("heading", { level: 1, name: "Panel de administración" })).toBeVisible();
  await expect(page.getByTestId("user-name").filter({ visible: true })).toHaveText(E2E_USERS.admin.name);
  await expect(logo(page)).toBeVisible();

  await page.getByRole("button", { name: "Salir" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/login\?next=%2Fadmin$/);
});

test("cashier logs in and lands on /pos with the brand layout", async ({ page }) => {
  await login(page, E2E_USERS.cashier);
  await expect(page).toHaveURL(/\/pos$/);
  await expect(page.getByRole("heading", { level: 1, name: "Caja" })).toBeVisible();
  await expect(page.getByTestId("user-name").filter({ visible: true })).toHaveText(E2E_USERS.cashier.name);
  await expect(logo(page)).toBeVisible();
});

test("a cashier cannot enter /admin", async ({ page }) => {
  await login(page, E2E_USERS.cashier);
  await expect(page).toHaveURL(/\/pos$/);
  await page.goto("/admin");
  await expect(page.getByRole("heading", { level: 1, name: "Acceso denegado" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Panel de administración" })).toHaveCount(0);
});

test("wrong credentials show one generic message and stay on /login", async ({ page }) => {
  await login(page, { email: E2E_USERS.admin.email, password: "no-es-la-clave" });
  await expect(page.locator("#login-error")).toContainText("Correo o contraseña incorrectos.");
  await expect(page).toHaveURL(/\/login$/);
});

for (const path of ["/admin", "/pos"]) {
  test(`without a session ${path} redirects to /login`, async ({ page }) => {
    await page.goto(path);
    await expect(page).toHaveURL(new RegExp(`/login\\?next=${encodeURIComponent(path)}$`));
    await expect(logo(page)).toBeVisible();
  });
}

test("a forged session cookie passes the proxy but not the DAL", async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: "rosinelda_session", value: "x".repeat(43), url: baseURL! }]);
  await page.goto("/pos");
  await expect(page).toHaveURL(/\/login\?next=%2Fpos$/);
});

test("after login the user returns to the page they asked for", async ({ page }) => {
  await page.goto("/pos");
  await expect(page).toHaveURL(/\/login\?next=%2Fpos$/);
  await page.getByLabel("Correo").fill(E2E_USERS.admin.email);
  await page.getByLabel("Contraseña").fill(E2E_USERS.admin.password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(/\/pos$/);
});
