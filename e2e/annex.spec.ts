import { expect, test, type Page } from "@playwright/test";
import { E2E_USERS } from "./support/users";

// Phase 12 (D-045): the panel draws the two sales charts (with the demonstration
// label when the range has few invoices) and the «Helado del día» picked there
// shows on the home page.

/** Logs in as the administrator through the form and waits for the panel. */
async function loginAdmin(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Correo").fill(E2E_USERS.admin.email);
  await page.getByLabel("Contraseña").fill(E2E_USERS.admin.password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

test("the panel draws both charts and the home page shows the «Helado del día»", async ({ page }) => {
  await loginAdmin(page);
  const charts = page.getByTestId("sales-charts").filter({ visible: true });
  await expect(charts.getByTestId("chart-hours")).toHaveAttribute("role", "img");
  await expect(charts.getByTestId("chart-hour-bar")).toHaveCount(10);
  await expect(charts.getByTestId("chart-products").getByTestId("chart-product-bar").first()).toBeVisible();
  // The label goes with the demonstration series and only with it.
  const demo = (await charts.getAttribute("data-demo")) === "true";
  await expect(charts.getByTestId("charts-demo-label")).toHaveCount(demo ? 1 : 0);

  await charts.getByRole("link", { name: "7 días" }).click();
  await expect(page).toHaveURL(/rango=7d/);
  await expect(page.getByRole("heading", { name: /últimos 7 días/ })).toBeVisible();

  const form = page.getByTestId("daily-form").filter({ visible: true });
  const option = form.getByLabel("Producto").locator("option").nth(1);
  const name = ((await option.textContent()) ?? "").split(" · ")[0];
  await form.getByLabel("Producto").selectOption({ index: 1 });
  await form.getByLabel("Texto corto (opcional)").fill("Prueba e2e del helado del día");
  await form.getByRole("button", { name: "Guardar" }).click();
  await expect(form.getByTestId("daily-message")).toContainText("guardado");

  await page.goto("/");
  const card = page.getByTestId("daily-pick");
  await expect(card).toBeVisible();
  await expect(card.getByTestId("daily-name")).toHaveText(name);
  await expect(card).toContainText("Prueba e2e del helado del día");
  await expect(card.getByTestId("daily-price")).toContainText("$");
});
