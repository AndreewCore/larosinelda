import { expect, test, type Browser, type Locator, type Page, type TestInfo } from "@playwright/test";
import { E2E_USERS } from "./support/users";

// Phase 6 (M6): a sale made at the till shows up on the panel with its
// payment method, and leaves every total once it is voided. The e2e database
// persists between runs and other specs sell today too, so the panel is read
// before and after and only the difference is asserted.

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

/** "$1,234.50" → 123450. */
const cents = (text: string | null) => Number((text ?? "").replace(/[^\d]/g, ""));

/** The panel's figures as the administrator sees them on screen. */
async function readPanel(admin: Page) {
  await admin.goto("/admin");
  const metrics = shown(admin.getByTestId("day-metrics"));
  await expect(metrics).toBeVisible();
  const row = (method: string) => metrics.locator(`[data-testid="method-row"][data-method="${method}"]`);
  return {
    salesCount: Number(await metrics.getByTestId("kpi-sales-count").textContent()),
    totalCents: cents(await metrics.getByTestId("kpi-sales-total").textContent()),
    voidedCount: Number(await metrics.getByTestId("kpi-voided-count").textContent()),
    transferCount: Number(await row("TRANSFER").getByTestId("method-count").textContent()),
    transferCents: cents(await row("TRANSFER").getByTestId("method-total").textContent()),
    cashCount: Number(await row("CASH").getByTestId("method-count").textContent()),
  };
}

/** An admin page in its own context and a fresh product at $2.50 (no recipe needed to sell it). */
async function setUp(browser: Browser, testInfo: TestInfo) {
  const context = await browser.newContext({ ...testInfo.project.use, baseURL: testInfo.project.use.baseURL });
  const admin = await context.newPage();
  await login(admin, "admin");
  const tag = `${testInfo.project.name} ${Date.now().toString(36)}`;
  const categories = await browserFetch(admin, "/api/catalog/categories", { method: "GET" });
  const bebidas = (categories.body.categories as { id: number; slug: string }[]).find((c) => c.slug === "bebidas")!;
  const name = `Limonada panel ${tag}`;
  const product = await browserFetch(admin, "/api/catalog/products", { method: "POST", json: { name, categoryId: bebidas.id, priceCents: 250 } });
  expect(product.status).toBe(201);
  return { admin, context, name };
}

test("sell at the till → the panel shows the sale and its method → void it → it leaves the totals", async ({ page, browser }, testInfo) => {
  const { admin, context, name } = await setUp(browser, testInfo);
  const before = await readPanel(admin);

  // 2 × $2.50 = $5.00 + IVA 15 % $0.75 = $5.75, paid by transfer.
  await login(page, "cashier");
  await page.goto("/pos");
  for (let i = 0; i < 2; i++) await shown(page.getByRole("button", { name: `Agregar ${name}`, exact: true })).click();
  await shown(page.getByRole("button", { name: "Transferencia", exact: true })).click();
  await shown(page.getByLabel("Referencia de la transferencia")).fill("trf 606060");
  await shown(page.getByRole("button", { name: /^Cobrar/ })).click();
  await expect(shown(page.getByTestId("sale-result"))).toBeVisible();
  await shown(page.getByTestId("open-invoice")).click();
  await expect(page).toHaveURL(/\/pos\/facturas\/\d+$/);
  const invoiceId = Number(new URL(page.url()).pathname.split("/").pop());

  const sold = await readPanel(admin);
  expect(sold.salesCount).toBe(before.salesCount + 1);
  expect(sold.totalCents).toBe(before.totalCents + 575);
  expect(sold.transferCount).toBe(before.transferCount + 1);
  expect(sold.transferCents).toBe(before.transferCents + 575);
  expect(sold.cashCount).toBe(before.cashCount);
  expect(sold.voidedCount).toBe(before.voidedCount);
  // The new product is ranked with its 2 units and $5.00 before IVA when it makes the top 5.
  const ranked = shown(admin.locator(`[data-testid="top-item"][data-product="${name}"]`));
  if ((await ranked.count()) > 0) await expect(ranked.first().getByTestId("top-revenue")).toHaveText("$5.00");

  // Void it from the invoice screen (with confirmation).
  await admin.goto(`/admin/facturas/${invoiceId}`);
  const form = shown(admin.getByTestId("void-form"));
  await form.getByLabel("Motivo de la anulación").fill("Prueba del panel: venta anulada");
  await form.getByTestId("void-submit").click();
  await form.getByTestId("void-submit").click();
  await expect(shown(admin.getByTestId("void-done"))).toBeVisible();

  const voided = await readPanel(admin);
  expect(voided.salesCount).toBe(before.salesCount);
  expect(voided.totalCents).toBe(before.totalCents);
  expect(voided.transferCount).toBe(before.transferCount);
  expect(voided.transferCents).toBe(before.transferCents);
  expect(voided.voidedCount).toBe(before.voidedCount + 1);
  await expect(shown(admin.locator(`[data-testid="top-item"][data-product="${name}"]`))).toHaveCount(0);

  // The API agrees with the screen.
  const api = await browserFetch(admin, "/api/dashboard", { method: "GET" });
  expect(api.status).toBe(200);
  expect(api.body.sales).toEqual({ salesCount: voided.salesCount, totalCents: voided.totalCents, voidedCount: voided.voidedCount });
  await context.close();
});

test("the panel fits the screen, shows every block and moves between days", async ({ page }) => {
  await login(page, "admin");
  for (const testId of ["day-picker", "low-stock-alert", "day-metrics", "method-totals", "stale-operations"]) {
    await expect(shown(page.getByTestId(testId)), testId).toBeVisible();
  }
  await expect(shown(page.getByTestId("method-row"))).toHaveCount(3);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  // A past day with no sales: zeros and a «Hoy» link back.
  await page.goto("/admin?day=2020-01-01");
  await expect(shown(page.getByTestId("day-metrics"))).toHaveAttribute("data-day", "2020-01-01");
  await expect(shown(page.getByTestId("kpi-sales-count"))).toHaveText("0");
  await expect(shown(page.getByTestId("kpi-sales-total"))).toHaveText("$0.00");
  await shown(page.getByRole("link", { name: "Hoy", exact: true })).click();
  await expect(page).toHaveURL(/\/admin$/);

  await page.goto("/admin?day=2026-02-31");
  await expect(shown(page.getByTestId("day-error"))).toContainText("fecha válida");
});

test("the cashier has no access to the panel: «Acceso denegado» and 403 from the API", async ({ page }) => {
  await login(page, "cashier");
  await page.goto("/admin");
  await expect(shown(page.getByRole("heading", { level: 1, name: "Acceso denegado" }))).toBeVisible();
  await expect(page.getByTestId("day-metrics")).toHaveCount(0);
  expect((await browserFetch(page, "/api/dashboard", { method: "GET" })).status).toBe(403);
  expect((await browserFetch(page, "/api/sales/operations/1/interrupt", { method: "POST" })).status).toBe(403);
});
