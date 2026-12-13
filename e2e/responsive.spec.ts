import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { E2E_USERS } from "./support/users";

// Phase 8 (R10, D-032): every screen fits the viewport on desktop and on a
// Pixel 7 (no horizontal scroll), and the main screens pass an axe scan for
// WCAG 2.1 A/AA (contrast included). Detail screens use records read or
// created through the API, so the suite also works on a fresh e2e database.

/** Logs in through the form and waits for the role's landing page. */
async function login(page: Page, role: "admin" | "cashier") {
  const user = E2E_USERS[role];
  await page.goto("/login");
  await page.getByLabel("Correo").fill(user.email);
  await page.getByLabel("Contraseña").fill(user.password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(role === "admin" ? /\/admin$/ : /\/pos$/);
}

/** Same-origin fetch from the page with the session cookie; returns status and JSON. */
function api<T>(page: Page, path: string, init: { method?: string; json?: unknown; headers?: Record<string, string> } = {}) {
  return page.evaluate(
    async ({ path, init }) => {
      const res = await fetch(path, {
        method: init.method ?? "GET",
        headers: { ...(init.json === undefined ? {} : { "content-type": "application/json" }), ...init.headers },
        body: init.json === undefined ? undefined : JSON.stringify(init.json),
      });
      return { status: res.status, body: (await res.json().catch(() => null)) as T };
    },
    { path, init },
  );
}

/** Horizontal overflow of the document in CSS pixels (0 = fits). */
const overflowX = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** The elements that stick out on the right, to make a failure readable. */
const widest = (page: Page) =>
  page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    return [...document.querySelectorAll("body *")]
      .filter((e) => e.getBoundingClientRect().right > vw + 0.5)
      .slice(-3)
      .map((e) => `<${e.tagName.toLowerCase()} class="${e.getAttribute("class") ?? ""}">`)
      .join(" ");
  });

/** Ids for the detail screens: existing records, or new ones when the database has none. */
async function detailIds(page: Page, project: string) {
  const { body: products } = await api<{ products: { id: number; name: string; priceCents: number }[] }>(page, "/api/catalog/products?scope=all");
  const { body: supplies } = await api<{ supplies: { id: number }[] }>(page, "/api/inventory/supplies");
  const product = products.products.find((p) => p.name === "Copa Rosinelda") ?? products.products[0];

  let { body: promos } = await api<{ promotions: { id: number }[] }>(page, "/api/promotions");
  if (promos.promotions.length === 0) {
    // Inactive, so it never shows on the public site of other tests.
    await api(page, "/api/promotions", { method: "POST", json: { title: `Responsive ${project}`, active: false } });
    ({ body: promos } = await api<{ promotions: { id: number }[] }>(page, "/api/promotions"));
  }

  let { body: invoices } = await api<{ items: { id: number }[] }>(page, "/api/invoices");
  if (invoices.items.length === 0) {
    const { body: s } = await api<{ settings: { ivaRateBp: number } }>(page, "/api/settings");
    const total = product.priceCents + Math.round((product.priceCents * s.settings.ivaRateBp) / 10_000);
    const sale = await api<{ invoice: { id: number } }>(page, "/api/sales/checkout", {
      method: "POST",
      headers: { "idempotency-key": `responsive-${project}-${Date.now()}` },
      json: { lines: [{ productId: product.id, quantity: 1 }], payment: { method: "CASH", tenderedCents: total }, expectedTotalCents: total },
    });
    expect(sale.status).toBe(201);
    ({ body: invoices } = await api<{ items: { id: number }[] }>(page, "/api/invoices"));
  }
  return { product: product.id, supply: supplies.supplies[0].id, promotion: promos.promotions[0].id, invoice: invoices.items[0].id };
}

test("no screen scrolls sideways: public site, login, POS, admin and its sub-pages, invoices and the ticket", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const visit = async (path: string) => {
    const res = await page.goto(path);
    expect(res?.status(), path).toBeLessThan(400);
    await expect(page.getByRole("heading", { level: 1 }).first(), path).toBeVisible();
    expect(await overflowX(page), `${path} overflows on ${testInfo.project.name}: ${await widest(page)}`).toBeLessThanOrEqual(0);
  };

  await visit("/");
  await visit("/carta");
  await visit("/#arma-tu-helado"); // the builder, a section of the home page since D-039
  await visit("/login");
  await login(page, "admin");
  const id = await detailIds(page, testInfo.project.name);
  for (const path of [
    "/admin",
    "/admin/catalogo",
    "/admin/catalogo/nuevo",
    "/admin/catalogo/categorias",
    `/admin/catalogo/${id.product}`,
    `/admin/catalogo/${id.product}/receta`,
    "/admin/inventario",
    "/admin/inventario/nuevo",
    `/admin/inventario/${id.supply}`,
    "/admin/facturas",
    `/admin/facturas/${id.invoice}`,
    "/admin/sitio",
    "/admin/promociones",
    "/admin/promociones/nuevo",
    `/admin/promociones/${id.promotion}`,
    "/admin/ajustes",
    "/pos",
    "/pos/facturas",
    `/pos/facturas/${id.invoice}`, // the printable ticket
  ]) {
    await visit(path);
  }

  const missing = await page.goto("/no-existe");
  expect(missing?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1, name: "Esta página no existe" })).toBeVisible();
  expect(await overflowX(page)).toBeLessThanOrEqual(0);
});

/** Runs axe (WCAG 2.0/2.1 A and AA) on the current page and expects no violations. */
async function expectNoAxeViolations(page: Page, label: string) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const summary = violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`);
  expect(summary, label).toEqual([]);
}

test("axe finds no WCAG A/AA violations on the main screens", async ({ page }) => {
  test.setTimeout(120_000);
  // The logo's serve animation fades the swirl in; scan the settled page.
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const path of ["/", "/carta", "/#arma-tu-helado", "/login"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await expectNoAxeViolations(page, path);
  }
  await login(page, "admin");
  for (const path of ["/admin", "/admin/catalogo", "/admin/catalogo/nuevo", "/admin/inventario", "/admin/facturas", "/admin/sitio", "/pos"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await expectNoAxeViolations(page, path);
  }
});
