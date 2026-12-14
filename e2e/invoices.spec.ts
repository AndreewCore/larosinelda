import { expect, test, type Browser, type Locator, type Page, type TestInfo } from "@playwright/test";
import { E2E_USERS } from "./support/users";

// Phase 5 (M4, T11): sell at the till, open and print the invoice, void it
// with a reason and see the stock come back. The e2e database persists between
// runs, so each test creates its own supply and product (unique names).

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

/** An admin page in its own context, with a supply of 50 units and a product whose recipe takes 2 of it. */
async function setUp(browser: Browser, testInfo: TestInfo) {
  const context = await browser.newContext({ baseURL: testInfo.project.use.baseURL });
  const admin = await context.newPage();
  await login(admin, "admin");
  const tag = `${testInfo.project.name} ${Date.now().toString(36)}`;
  const supply = await browserFetch(admin, "/api/inventory/supplies", { method: "POST", json: { name: `Pulpa e2e ${tag}`, unit: "g", minStock: 1, initialQty: 50 } });
  expect(supply.status).toBe(201);
  const categories = await browserFetch(admin, "/api/catalog/categories", { method: "GET" });
  const bebidas = (categories.body.categories as { id: number; slug: string }[]).find((c) => c.slug === "bebidas")!;
  const name = `Batido e2e ${tag}`;
  const product = await browserFetch(admin, "/api/catalog/products", { method: "POST", json: { name, categoryId: bebidas.id, priceCents: 250 } });
  expect(product.status).toBe(201);
  const recipe = await browserFetch(admin, `/api/inventory/recipes/${product.body.product.id}`, {
    method: "PUT",
    json: { expectedVersion: product.body.product.version, items: [{ supplyId: supply.body.supply.id, quantity: 2 }] },
  });
  expect(recipe.status).toBe(200);
  return { admin, context, name, supplyId: supply.body.supply.id as number };
}

/** As the cashier: sells `quantity` × `name` in cash and returns the invoice number shown by the till. */
async function sell(page: Page, name: string, quantity: number) {
  await page.goto("/pos");
  for (let i = 0; i < quantity; i++) await shown(page.getByRole("button", { name: `Agregar ${name}`, exact: true })).click();
  await shown(page.getByLabel("Efectivo recibido (USD)")).fill("20");
  await shown(page.getByRole("button", { name: /^Cobrar/ })).click();
  const result = shown(page.getByTestId("sale-result"));
  await expect(result).toBeVisible();
  return (await result.getByTestId("invoice-number").textContent())!;
}

test("sell → open the invoice → print view → void with a reason → stock back in the history → listed as voided", async ({ page, browser }, testInfo) => {
  const { admin, context, name, supplyId } = await setUp(browser, testInfo);
  await login(page, "cashier");

  // 2 × 2.50 = 5.00 + IVA 15 % 0.75 = 5.75; the recipe takes 2 g each → 50 − 4 = 46 g.
  const number = await sell(page, name, 2);
  await shown(page.getByTestId("open-invoice")).click();
  await expect(page).toHaveURL(/\/pos\/facturas\/\d+$/);
  const invoiceUrl = page.url();
  const ticket = shown(page.getByTestId("invoice-ticket"));
  await expect(ticket.getByTestId("ticket-number")).toHaveText(number);
  await expect(ticket.getByTestId("ticket-customer")).toHaveText("Consumidor final");
  await expect(ticket.getByTestId("ticket-line")).toHaveCount(1);
  await expect(ticket.getByTestId("ticket-line")).toContainText(`2 × ${name}`);
  await expect(ticket.getByTestId("ticket-subtotal")).toHaveText("$5.00");
  await expect(ticket.getByTestId("ticket-iva")).toHaveText("$0.75");
  await expect(ticket.getByTestId("ticket-total")).toHaveText("$5.75");
  await expect(ticket.getByTestId("ticket-method")).toHaveText("Efectivo");
  await expect(shown(page.getByTestId("invoice-status"))).toHaveText("Emitida");
  // Demo turn QR (D-044): the turn is the sequence modulo 100 and the QR is an inline SVG path.
  await expect(ticket.getByTestId("ticket-turn-number")).toHaveText(number.slice(-2));
  await expect(ticket.getByTestId("ticket-turn-qr").locator("path")).toHaveAttribute("d", /^M\d/);

  // «Imprimir» opens the browser dialog (stubbed: headless browsers have none)…
  await page.evaluate(() => {
    (window as unknown as { printed: number }).printed = 0;
    window.print = () => void (window as unknown as { printed: number }).printed++;
  });
  await shown(page.getByTestId("print-invoice")).click();
  expect(await page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);
  // …and in print media only the ticket remains, in black on white.
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("banner")).toBeHidden();
  await expect(page.getByTestId("print-invoice")).toBeHidden();
  await expect(ticket).toBeVisible();
  expect(await ticket.getByTestId("ticket-number").evaluate((el) => getComputedStyle(el).color)).toBe("rgb(0, 0, 0)");
  await expect(ticket.getByTestId("ticket-turn-qr")).toBeVisible();
  await page.emulateMedia({ media: "screen" });

  // The cashier may print but not void (D-020).
  await expect(shown(page.getByTestId("void-not-allowed"))).toBeVisible();
  await expect(page.getByTestId("void-form")).toHaveCount(0);

  // Admin finds it by number and voids it with a reason.
  await admin.goto(`/admin/facturas?number=${number}`);
  const row = shown(admin.getByTestId("invoice-row"));
  await expect(row).toHaveCount(1);
  await row.getByRole("link", { name: number }).click();
  await expect(admin).toHaveURL(/\/admin\/facturas\/\d+$/);
  const form = shown(admin.getByTestId("void-form"));
  await form.getByLabel("Motivo de la anulación").fill("corto");
  await form.getByTestId("void-submit").click();
  await expect(shown(admin.getByTestId("void-error"))).toContainText("al menos 10 caracteres");
  await form.getByLabel("Motivo de la anulación").fill("Cliente devolvió el pedido e2e");
  await form.getByTestId("void-submit").click();
  await expect(form.getByTestId("void-submit")).toHaveText(/Confirmar anulación/);
  await form.getByTestId("void-submit").click();
  await expect(shown(admin.getByTestId("void-done"))).toContainText("no hubo cobro");
  await expect(shown(admin.getByTestId("void-done"))).not.toContainText(/reembolso|reverso/i);
  const voided = shown(admin.getByTestId("ticket-voided"));
  await expect(voided).toContainText("ANULADA");
  await expect(voided.getByTestId("ticket-void-reason")).toHaveText("Cliente devolvió el pedido e2e");
  await expect(voided).toContainText(E2E_USERS.admin.name);
  await expect(shown(admin.getByTestId("invoice-status"))).toHaveText("Anulada");

  // A second void is refused without changes.
  const invoiceId = Number(new URL(admin.url()).pathname.split("/").pop());
  const again = await browserFetch(admin, `/api/invoices/${invoiceId}/void`, { method: "POST", json: { reason: "Segundo intento de anulación" } });
  expect(again.status).toBe(409);
  expect(again.body.error.code).toBe("INVOICE_ALREADY_VOIDED");

  // M4: voiding returns the stock — 46 g → 50 g, with one VOID_RETURN on top of the history.
  await admin.goto(`/admin/inventario/${supplyId}`);
  await expect(shown(admin.getByTestId("supply-stock"))).toContainText("50");
  const rows = shown(admin.getByTestId("movement-row"));
  await expect(rows.first()).toHaveAttribute("data-type", "VOID_RETURN");
  await expect(rows.first()).toContainText(`Anulación de la factura ${number}`);
  await expect(rows.first()).toContainText("+4");
  await expect(shown(admin.locator('[data-testid="movement-row"][data-type="SALE_OUT"]'))).toHaveCount(1);

  // Listed as voided, for the admin and for the cashier.
  await admin.goto(`/admin/facturas?status=VOIDED&number=${number}`);
  await expect(shown(admin.getByTestId("invoice-row")).getByTestId("invoice-status")).toHaveText("Anulada");
  await page.goto(`/pos/facturas?number=${number}`);
  await expect(shown(page.getByTestId("invoice-row")).getByTestId("invoice-status")).toHaveText("Anulada");
  await page.goto(invoiceUrl);
  await expect(shown(page.getByTestId("ticket-voided"))).toContainText("ANULADA");
  await context.close();
});

test("the cashier cannot void: no form, «Acceso denegado» in the admin list and 403 from the API, invoice untouched", async ({ page, browser }, testInfo) => {
  const { context, name } = await setUp(browser, testInfo);
  await login(page, "cashier");
  const number = await sell(page, name, 1);
  await shown(page.getByTestId("open-invoice")).click();
  await expect(page).toHaveURL(/\/pos\/facturas\/\d+$/);
  const invoiceId = Number(new URL(page.url()).pathname.split("/").pop());
  await expect(page.getByTestId("void-form")).toHaveCount(0);

  const denied = await browserFetch(page, `/api/invoices/${invoiceId}/void`, { method: "POST", json: { reason: "Intento del cajero de anular" } });
  expect(denied.status).toBe(403);
  const after = await browserFetch(page, `/api/invoices/${invoiceId}`, { method: "GET" });
  expect(after.status).toBe(200);
  expect(after.body.invoice).toMatchObject({ number, status: "ISSUED", voided: null });

  await page.goto("/admin/facturas");
  await expect(shown(page.getByRole("heading", { name: "Acceso denegado" }))).toBeVisible();
  await context.close();
});
