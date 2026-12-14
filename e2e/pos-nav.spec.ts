import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { drawerTrigger, goToSection, staffNavSettled } from "./support/nav";
import { E2E_USERS } from "./support/users";

// Phase 10.0 (D-036): the till offers the panel to whoever may enter it. Run on
// desktop (links in the bar) and Pixel 7 (links in the drawer, D-032).

/** Logs in through the form and waits for the role's landing page. */
async function login(page: Page, role: "admin" | "cashier") {
  const user = E2E_USERS[role];
  await page.goto("/login");
  await page.getByLabel("Correo").fill(user.email);
  await page.getByLabel("Contraseña").fill(user.password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(role === "admin" ? /\/admin$/ : /\/pos$/);
}

/** Labels of the staff section links as the user sees them: the bar, or the drawer on phones (left closed). */
async function sectionLabels(page: Page): Promise<string[]> {
  await staffNavSettled(page);
  const trigger = drawerTrigger(page);
  if (await trigger.isVisible()) {
    await trigger.click();
    const drawer = page.getByTestId("nav-drawer");
    await expect(drawer).toBeVisible();
    const labels = await drawer.getByRole("link").allInnerTexts();
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    return labels.map((l) => l.trim());
  }
  return (await page.getByRole("navigation", { name: "Secciones" }).getByRole("link").allInnerTexts()).map((l) => l.trim());
}

/** Runs axe (WCAG 2.0/2.1 A and AA) on the current page and expects no violations. */
async function expectNoAxeViolations(page: Page, label: string) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const summary = violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`);
  expect(summary, label).toEqual([]);
}

test("the administrator goes from the till back to the panel with the «Panel» link", async ({ page }) => {
  await login(page, "admin");
  await page.goto("/pos");
  await expect(page.getByTestId("user-role").filter({ visible: true })).toHaveText("Administrador");
  expect(await sectionLabels(page)).toEqual(["Caja", "Facturas", "Cocina", "Panel"]);
  await goToSection(page, "Panel");
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole("heading", { name: "Panel de administración" })).toBeVisible();
  // The role never changed: the panel still has its full navigation.
  await expect(page.getByTestId("user-role").filter({ visible: true })).toHaveText("Administrador");
});

test("the cashier sees no «Panel» link in the till and /admin still denies access", async ({ page }) => {
  await login(page, "cashier");
  expect(await sectionLabels(page)).toEqual(["Caja", "Facturas", "Cocina"]);
  await expect(page.getByRole("link", { name: "Panel", exact: true })).toHaveCount(0);
  await page.goto("/admin");
  await expect(page.getByRole("heading", { level: 1, name: "Acceso denegado" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Panel de administración" })).toHaveCount(0);
});

for (const role of ["admin", "cashier"] as const) {
  test(`axe finds no WCAG A/AA violations on /pos for the ${role}, drawer included on phones`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await login(page, role);
    await page.goto("/pos");
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await staffNavSettled(page);
    await expectNoAxeViolations(page, `/pos (${role})`);
    const trigger = drawerTrigger(page);
    if (await trigger.isVisible()) {
      await trigger.click();
      await expect(page.getByTestId("nav-drawer")).toBeVisible();
      await expectNoAxeViolations(page, `/pos drawer (${role})`);
    }
  });
}
