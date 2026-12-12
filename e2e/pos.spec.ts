import { expect, test, type Locator, type Page } from "@playwright/test";
import { E2E_USERS } from "./support/users";

// Phase 4 (M2, M3, M5, R3): the cashier sells from the touch till. The e2e
// database persists between runs, so each test creates its own supply and
// product (unique names) and checks the stock of that supply only.

/** Logs in through the form and waits for the role's landing page. */
async function login(page: Page, role: "admin" | "cashier") {
  const user = E2E_USERS[role];
  await page.goto("/login");
  await page.getByLabel("Correo").fill(user.email);
  await page.getByLabel("Contraseña").fill(user.password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(role === "admin" ? /\/admin$/ : /\/pos$/);
}

/** Same-origin fetch from the page, carrying the session cookie like the real UI does. */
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

/** Only what is on screen: Next keeps recently visited routes mounted but hidden (React Activity). */
const shown = (l: Locator) => l.filter({ visible: true });

/** As admin: a supply with 50 units and a product whose recipe takes 1 unit of it. */
async function setUpProduct(admin: Page, project: string) {
  const tag = `${project} ${Date.now().toString(36)}`;
  const supply = await browserFetch(admin, "/api/inventory/supplies", { method: "POST", json: { name: `Vaso e2e ${tag}`, unit: "unit", minStock: 1, initialQty: 50 } });
  expect(supply.status).toBe(201);
  const categories = await browserFetch(admin, "/api/catalog/categories", { method: "GET" });
  const bebidas = (categories.body.categories as { id: number; slug: string }[]).find((c) => c.slug === "bebidas")!;
  const name = `Limonada e2e ${tag}`;
  const product = await browserFetch(admin, "/api/catalog/products", { method: "POST", json: { name, categoryId: bebidas.id, priceCents: 250 } });
  expect(product.status).toBe(201);
  const recipe = await browserFetch(admin, `/api/inventory/recipes/${product.body.product.id}`, {
    method: "PUT",
    json: { expectedVersion: product.body.product.version, items: [{ supplyId: supply.body.supply.id, quantity: 1 }] },
  });
  expect(recipe.status).toBe(200);
  return { name, supplyId: supply.body.supply.id as number };
}

/** Adds `times` units of `name` to the cart by tapping its card. */
async function add(page: Page, name: string, times = 1) {
  for (let i = 0; i < times; i++) await shown(page.getByRole("button", { name: `Agregar ${name}`, exact: true })).click();
}

/** Taps «Cobrar» and waits for the confirmed sale; returns its invoice number. */
async function payAndConfirm(page: Page) {
  await shown(page.getByRole("button", { name: /^Cobrar/ })).click();
  const result = shown(page.getByTestId("sale-result"));
  await expect(result).toBeVisible();
  const number = (await result.getByTestId("invoice-number").textContent())!;
  expect(number).toMatch(/^\d{3}-\d{3}-\d{9}$/);
  return number;
}

test("cashier sells with a discount and each payment method, a declined card sells nothing, and the stock drops in the history", async ({ page, browser }, testInfo) => {
  const adminContext = await browser.newContext({ baseURL: testInfo.project.use.baseURL });
  const admin = await adminContext.newPage();
  await login(admin, "admin");
  const { name, supplyId } = await setUpProduct(admin, testInfo.project.name);

  await login(page, "cashier");
  await page.reload(); // the new product was created after the till loaded

  // Cash, 2 units with 10 % off: 5.00 − 0.50 = 4.50 + IVA 15 % 0.68 = 5.18; change from 10.00.
  await add(page, name, 2);
  await expect(shown(page.getByTestId("cart-line")).filter({ hasText: name }).getByTestId("cart-qty")).toHaveText("2");
  await shown(page.getByRole("button", { name: "%", exact: true })).click();
  await shown(page.getByLabel("Descuento (%)")).fill("10");
  await expect(shown(page.getByTestId("total-discount"))).toHaveText("−$0.50");
  await expect(shown(page.getByTestId("total-total"))).toHaveText("$5.18");
  await shown(page.getByLabel("Efectivo recibido (USD)")).fill("10");
  await expect(shown(page.getByTestId("cash-change"))).toContainText("$4.82");
  const first = await payAndConfirm(page);
  await expect(shown(page.getByTestId("sale-change"))).toContainText("$4.82");
  await expect(shown(page.getByTestId("sale-result"))).toContainText("No se realizó ningún cobro real");
  await shown(page.getByRole("button", { name: "Nueva venta" })).click();

  // Approved test card.
  await add(page, name);
  await shown(page.getByRole("button", { name: "Tarjeta de prueba", exact: true })).click();
  await shown(page.getByRole("radio", { name: "Tarjeta demo · aprobada" })).click();
  const second = await payAndConfirm(page);
  expect(second).not.toBe(first);
  await shown(page.getByRole("button", { name: "Nueva venta" })).click();

  // Transfer with a reference (normalised to upper case).
  await add(page, name);
  await shown(page.getByRole("button", { name: "Transferencia", exact: true })).click();
  await shown(page.getByLabel("Referencia de la transferencia")).fill("trf 123456");
  await payAndConfirm(page);
  await expect(shown(page.getByTestId("sale-reference"))).toHaveText("TRF123456");
  await shown(page.getByRole("button", { name: "Nueva venta" })).click();

  // Declined card: the rejection is shown and the cart stays for another method (R3).
  await add(page, name);
  await shown(page.getByRole("button", { name: "Tarjeta de prueba", exact: true })).click();
  await shown(page.getByRole("radio", { name: "Tarjeta demo · fondos insuficientes" })).click();
  await shown(page.getByRole("button", { name: /^Cobrar/ })).click();
  const outcome = shown(page.getByTestId("pos-outcome"));
  await expect(outcome).toHaveAttribute("data-kind", "declined");
  await expect(outcome).toContainText("No se registró ninguna venta");
  await expect(shown(page.getByTestId("sale-result"))).toHaveCount(0);
  await expect(shown(page.getByTestId("cart-line"))).toHaveCount(1);

  // M5: 2 + 1 + 1 units sold → 50 − 4 = 46, one SALE_OUT per sale; the declined card took nothing.
  await admin.goto(`/admin/inventario/${supplyId}`);
  await expect(shown(admin.getByTestId("supply-stock"))).toContainText("46");
  const sales = shown(admin.locator('[data-testid="movement-row"][data-type="SALE_OUT"]'));
  await expect(sales).toHaveCount(3);
  await expect(sales.first()).toContainText("Venta");
  await adminContext.close();
});

test("a double tap on «Cobrar» sends one attempt and creates one sale", async ({ page, browser }, testInfo) => {
  const adminContext = await browser.newContext({ baseURL: testInfo.project.use.baseURL });
  const admin = await adminContext.newPage();
  await login(admin, "admin");
  const { name, supplyId } = await setUpProduct(admin, testInfo.project.name);

  await login(page, "cashier");
  await page.reload();
  const keys: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/api/sales/checkout")) keys.push(r.headers()["idempotency-key"]);
  });
  await add(page, name);
  await shown(page.getByLabel("Efectivo recibido (USD)")).fill("5");
  await shown(page.getByRole("button", { name: /^Cobrar/ })).dblclick();
  await expect(shown(page.getByTestId("sale-result"))).toBeVisible();
  expect(new Set(keys).size).toBe(1);

  await admin.goto(`/admin/inventario/${supplyId}`);
  await expect(shown(admin.getByTestId("supply-stock"))).toContainText("49");
  await expect(shown(admin.locator('[data-testid="movement-row"][data-type="SALE_OUT"]'))).toHaveCount(1);
  await adminContext.close();
});

test("the till fits the screen and its touch targets are at least 44 px", async ({ page }) => {
  await login(page, "cashier");
  const targets = shown(page.locator('[role="tab"], [data-testid="pos-product"] button'));
  await expect(targets.first()).toBeVisible();
  // A row wider than the screen makes a phone zoom the whole till out (layout viewport > device width).
  expect(await page.evaluate(() => window.innerWidth)).toBe(page.viewportSize()!.width);
  for (const box of await targets.evaluateAll((els) => els.slice(0, 12).map((e) => e.getBoundingClientRect()))) {
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
  }
});
