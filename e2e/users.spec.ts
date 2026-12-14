import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import { staffNavSettled } from "./support/nav";
import { E2E_USERS } from "./support/users";

// Phase 11.5 (D-043): user management, temporary passwords, «Mi cuenta» and
// the login lock, on desktop and Pixel 7. Every account these tests create has
// its own e-mail (project + time), and none touches the seeded admin's or
// cashier's password, so tests that log in with them or list users are not
// affected.

const GENERIC = "Correo o contraseña incorrectos.";

/** An e-mail no other test or run uses. */
function uniqueEmail(testInfo: TestInfo, tag: string): string {
  return `e2e-${tag}-${testInfo.project.name}-${Date.now()}-${testInfo.repeatEachIndex}@rosinelda.test`;
}

/** Fills and submits the login form; does not wait for where it lands. */
async function submitLogin(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Correo").fill(email);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Ingresar" }).click();
}

/** Logs in as a seeded account and waits for its landing page. */
async function loginSeeded(page: Page, role: "admin" | "cashier") {
  await submitLogin(page, E2E_USERS[role].email, E2E_USERS[role].password);
  await expect(page).toHaveURL(role === "admin" ? /\/admin$/ : /\/pos$/);
}

/** Creates a cashier through the /admin/usuarios form; returns the temporary password shown once. */
async function createCashier(page: Page, name: string, email: string): Promise<string> {
  await page.goto("/admin/usuarios");
  const form = page.getByRole("form", { name: "Nuevo usuario" });
  await form.getByLabel("Nombre").fill(name);
  await form.getByLabel("Correo").fill(email);
  await form.getByLabel("Rol").selectOption("CASHIER");
  await form.getByRole("button", { name: "Crear usuario" }).click();
  const notice = page.getByTestId("temporary-password");
  await expect(notice).toBeVisible();
  const temporary = (await notice.getByTestId("temporary-password-value").innerText()).trim();
  expect(temporary).toMatch(/^[A-HJ-NP-Za-km-np-z2-9]{14}$/);
  return temporary;
}

/** A second, independent browser session (its own cookies). */
async function newSession(browser: Browser, testInfo: TestInfo): Promise<Page> {
  const context = await browser.newContext({ ...testInfo.project.use });
  return context.newPage();
}

/** Replaces a temporary password on «Elige tu contraseña». */
async function choosePassword(page: Page, password: string) {
  await expect(page).toHaveURL(/\/cuenta\/contrasena$/);
  await expect(page.getByRole("heading", { level: 1, name: "Elige tu contraseña" })).toBeVisible();
  await page.getByLabel("Nueva contraseña", { exact: true }).fill(password);
  await page.getByLabel("Repite la nueva contraseña").fill(password);
  await page.getByRole("button", { name: "Guardar y continuar" }).click();
}

/** Runs axe (WCAG 2.0/2.1 A and AA) on the current page and expects no violations. */
async function expectNoAxeViolations(page: Page, label: string) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const summary = violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`);
  expect(summary, label).toEqual([]);
}

/** How far the page scrolls sideways (0 when it does not). */
const overflowX = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const rowOf = (page: Page, email: string) => page.locator(`[data-testid="user-row"][data-email="${email}"]`);

test("the administrator creates a cashier and sees the temporary password only once", async ({ page }, testInfo) => {
  const email = uniqueEmail(testInfo, "alta");
  await loginSeeded(page, "admin");
  const temporary = await createCashier(page, "Cajera de prueba", email);
  await expectNoAxeViolations(page, "/admin/usuarios with the temporary password");
  expect(await overflowX(page)).toBe(0);

  await page.getByRole("button", { name: "Listo" }).click();
  await expect(page.getByTestId("temporary-password")).toHaveCount(0);
  await expect(rowOf(page, email)).toContainText("Debe cambiar la contraseña");
  await page.reload();
  await expect(rowOf(page, email)).toBeVisible();
  await expect(page.getByText(temporary)).toHaveCount(0);
  expect(await page.content()).not.toContain(temporary);
  await expectNoAxeViolations(page, "/admin/usuarios");
});

test("the new cashier must choose a password before anything else, then reaches the till", async ({ page, browser }, testInfo) => {
  const email = uniqueEmail(testInfo, "primer");
  await loginSeeded(page, "admin");
  const temporary = await createCashier(page, "Cajero Nuevo", email);

  const cashier = await newSession(browser, testInfo);
  await submitLogin(cashier, email, temporary);
  await expect(cashier).toHaveURL(/\/cuenta\/contrasena$/);
  await expectNoAxeViolations(cashier, "«Elige tu contraseña»");
  // Every staff page sends them back until they choose; the API answers 403 meanwhile.
  await cashier.goto("/pos");
  await expect(cashier).toHaveURL(/\/cuenta\/contrasena$/);
  expect((await cashier.request.get("/api/settings")).status()).toBe(403);
  await staffNavSettled(cashier);
  await expect(cashier.getByRole("navigation", { name: "Secciones" }).getByRole("link")).toHaveCount(0);

  // The temporary one cannot be kept.
  await choosePassword(cashier, temporary);
  await expect(cashier.getByText("La nueva contraseña debe ser distinta de la actual.")).toBeVisible();
  await expect(cashier).toHaveURL(/\/cuenta\/contrasena$/);

  await choosePassword(cashier, "helado de mora y coco");
  await expect(cashier).toHaveURL(/\/pos$/);
  await expect(cashier.getByRole("heading", { level: 1, name: "Caja" })).toBeVisible();
  await cashier.context().close();
});

test("deactivating a cashier ends their open session at once", async ({ page, browser }, testInfo) => {
  const email = uniqueEmail(testInfo, "baja");
  await loginSeeded(page, "admin");
  const temporary = await createCashier(page, "Cajera Temporal", email);
  await page.getByRole("button", { name: "Listo" }).click();

  const cashier = await newSession(browser, testInfo);
  await submitLogin(cashier, email, temporary);
  await choosePassword(cashier, "una clave para la baja");
  await expect(cashier).toHaveURL(/\/pos$/);

  await rowOf(page, email).getByRole("button", { name: "Desactivar a Cajera Temporal" }).click();
  await expect(rowOf(page, email)).toContainText("Desactivado");

  await cashier.reload();
  await expect(cashier).toHaveURL(/\/login\?next=%2Fpos$/);
  await submitLogin(cashier, email, "una clave para la baja");
  await expect(cashier.locator("#login-error")).toHaveText(GENERIC);
  await cashier.context().close();
});

test("«Mi cuenta» shows who is signed in and changes the password, asking for the current one", async ({ page, browser }, testInfo) => {
  const email = uniqueEmail(testInfo, "cuenta");
  await loginSeeded(page, "admin");
  const temporary = await createCashier(page, "Cajero Cuenta", email);

  const cashier = await newSession(browser, testInfo);
  await submitLogin(cashier, email, temporary);
  await choosePassword(cashier, "primera clave propia");
  await expect(cashier).toHaveURL(/\/pos$/);

  await cashier.getByTestId("account-link").filter({ visible: true }).click();
  await expect(cashier).toHaveURL(/\/cuenta$/);
  const details = cashier.getByTestId("account-details");
  await expect(details).toContainText("Cajero Cuenta");
  await expect(details).toContainText(email);
  await expect(details).toContainText("Cajero");
  await expectNoAxeViolations(cashier, "«Mi cuenta»");
  expect(await overflowX(cashier)).toBe(0);

  const form = cashier.getByRole("form", { name: "Cambiar contraseña" });
  await form.getByLabel("Contraseña actual").fill("no es la actual");
  await form.getByLabel("Nueva contraseña", { exact: true }).fill("segunda clave propia");
  await form.getByLabel("Repite la nueva contraseña").fill("segunda clave propia");
  await form.getByRole("button", { name: "Cambiar contraseña" }).click();
  await expect(cashier.getByText("La contraseña actual no es correcta.")).toBeVisible();

  await form.getByLabel("Contraseña actual").fill("primera clave propia");
  await form.getByRole("button", { name: "Cambiar contraseña" }).click();
  await expect(cashier.getByText("Contraseña cambiada.")).toBeVisible();

  await cashier.getByRole("button", { name: "Salir" }).filter({ visible: true }).click();
  await expect(cashier).toHaveURL(/\/login$/);
  await submitLogin(cashier, email, "primera clave propia");
  await expect(cashier.locator("#login-error")).toHaveText(GENERIC);
  await submitLogin(cashier, email, "segunda clave propia");
  await expect(cashier).toHaveURL(/\/pos$/);
  await cashier.context().close();
});

test("the 6th failed attempt is locked with the same generic message, even with the right password", async ({ page, browser }, testInfo) => {
  const email = uniqueEmail(testInfo, "bloqueo");
  await loginSeeded(page, "admin");
  const temporary = await createCashier(page, "Cajero Bloqueo", email);

  const visitor = await newSession(browser, testInfo);
  for (let attempt = 1; attempt <= 5; attempt++) {
    await submitLogin(visitor, email, `clave equivocada ${attempt}`);
    await expect(visitor.locator("#login-error")).toHaveText(GENERIC);
  }
  // The 6th, with the right password: locked, and indistinguishable from a wrong one.
  await submitLogin(visitor, email, temporary);
  await expect(visitor.locator("#login-error")).toHaveText(GENERIC);
  await expect(visitor).toHaveURL(/\/login$/);
  await visitor.context().close();
});

test("a cashier neither sees nor opens /admin/usuarios, and the API answers 403", async ({ page }) => {
  await loginSeeded(page, "cashier");
  await staffNavSettled(page);
  await expect(page.locator('a[href="/admin/usuarios"]')).toHaveCount(0);

  await page.goto("/admin/usuarios");
  await expect(page.getByRole("heading", { level: 1, name: "Acceso denegado" })).toBeVisible();
  await expect(page.getByTestId("user-row")).toHaveCount(0);
  await expect(page.locator('a[href="/admin/usuarios"]')).toHaveCount(0);
  await expect(page.getByText("Administración", { exact: true })).toHaveCount(0);

  expect((await page.request.get("/api/users")).status()).toBe(403);
  const create = await page.request.post("/api/users", { data: { name: "Intruso", email: "intruso@rosinelda.test", role: "ADMIN" } });
  expect(create.status()).toBe(403);
});

test("the administrator sees «Usuarios» in the sidebar and «Mi cuenta» at its foot", async ({ page }) => {
  await loginSeeded(page, "admin");
  await staffNavSettled(page);
  await page.getByTestId("account-link").filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/cuenta$/);
  await expect(page.getByTestId("account-details")).toContainText("Administrador");
  await expectNoAxeViolations(page, "«Mi cuenta» (admin)");
  await page.goto("/admin");
  await staffNavSettled(page);
  const links = page.locator('a[href="/admin/usuarios"]');
  await expect(links.first()).toBeAttached();
});
