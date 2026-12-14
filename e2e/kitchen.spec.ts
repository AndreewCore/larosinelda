import { expect, test, type Page } from "@playwright/test";
import { goToSection } from "./support/nav";
import { E2E_USERS } from "./support/users";

// Phase 12c (D-047): a sale made at the till shows on /pos/cocina as «En
// preparación» with its turn, and its big button moves it to «Listo». The e2e
// database persists between runs, so the product has a unique name.

/** Logs in through the form and waits for the role's landing page. */
async function login(page: Page, role: "admin" | "cashier") {
  await page.goto("/login");
  await page.getByLabel("Correo").fill(E2E_USERS[role].email);
  await page.getByLabel("Contraseña").fill(E2E_USERS[role].password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(role === "admin" ? /\/admin$/ : /\/pos$/);
}

/** Same-origin fetch from the page, carrying the session cookie. */
function browserFetch(page: Page, path: string, init: { method: string; json?: unknown }) {
  return page.evaluate(async ({ path, init }) => {
    const res = await fetch(path, {
      method: init.method,
      headers: init.json === undefined ? undefined : { "content-type": "application/json" },
      body: init.json === undefined ? undefined : JSON.stringify(init.json),
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  }, { path, init });
}

test("sell at the till → the order is «En preparación» in the kitchen → its button moves it to «Listo»", async ({ page, browser }, testInfo) => {
  // A product with no recipe: no stock to run out between runs.
  const context = await browser.newContext({ baseURL: testInfo.project.use.baseURL });
  const admin = await context.newPage();
  await login(admin, "admin");
  const categories = await browserFetch(admin, "/api/catalog/categories", { method: "GET" });
  const bebidas = (categories.body.categories as { id: number; slug: string }[]).find((c) => c.slug === "bebidas")!;
  const name = `Jugo cocina e2e ${testInfo.project.name} ${Date.now().toString(36)}`;
  expect((await browserFetch(admin, "/api/catalog/products", { method: "POST", json: { name, categoryId: bebidas.id, priceCents: 150 } })).status).toBe(201);
  await context.close();

  await login(page, "cashier");
  const shown = <T extends ReturnType<Page["getByTestId"]>>(l: T) => l.filter({ visible: true });
  await shown(page.getByRole("button", { name: `Agregar ${name}`, exact: true })).click();
  await shown(page.getByLabel("Efectivo recibido (USD)")).fill("20");
  await shown(page.getByRole("button", { name: /^Cobrar/ })).click();
  const number = (await shown(page.getByTestId("sale-result")).getByTestId("invoice-number").textContent())!;

  await goToSection(page, "Cocina");
  await expect(page).toHaveURL(/\/pos\/cocina$/);
  const card = page.getByTestId("kitchen-order").filter({ hasText: name });
  await expect(card).toHaveAttribute("data-status", "PREPARING");
  await expect(card.getByTestId("kitchen-turn")).toHaveText(number.slice(-2));
  await expect(page.getByTestId("kitchen-column-PREPARING").getByTestId("kitchen-order").filter({ hasText: name })).toHaveCount(1);
  const button = card.getByTestId("kitchen-advance");
  expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await button.click();
  await expect(page.getByTestId("kitchen-column-READY").getByTestId("kitchen-order").filter({ hasText: name })).toHaveAttribute("data-status", "READY");
});
