import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { goToSection } from "./support/nav";
import { E2E_USERS } from "./support/users";

// Phase 2 (M1, R5, R6): catalogue and IVA, on desktop and Pixel 7. The e2e
// database persists between runs, so every product created here has a unique name.

// Playwright runs from the repository root and loads specs as CommonJS (no import.meta).
const PHOTO = resolve("assets/images/products/copa-mix/p1146137-480.webp");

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
function browserFetch(page: Page, path: string, init: { method: string; json?: unknown; multipart?: boolean }) {
  return page.evaluate(async ({ path, init }) => {
    let body: BodyInit | undefined;
    const headers: Record<string, string> = {};
    if (init.multipart) {
      body = new FormData();
      body.set("file", new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])]), "x.png");
    } else if (init.json !== undefined) {
      body = JSON.stringify(init.json);
      headers["content-type"] = "application/json";
    }
    const res = await fetch(path, { method: init.method, headers, body });
    return { status: res.status, body: await res.json().catch(() => null) };
  }, { path, init });
}

const row = (page: Page, name: string) => page.locator(`[data-testid="product-row"][data-product="${name}"]`);
const posCard = (page: Page, name: string) => page.locator(`[data-testid="pos-product"][data-product="${name}"]`);

/** True once the <img> inside `scope` has actually loaded its file. */
async function imageLoaded(scope: ReturnType<Page["locator"]>) {
  const img = scope.locator("img").first();
  await expect(img).toBeVisible();
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
}

test("admin creates a product with a photo, edits its price and the POS shows it at once", async ({ page }, testInfo) => {
  const name = `Copa e2e ${testInfo.project.name} ${Date.now().toString(36)}`;
  await login(page, "admin");
  await goToSection(page, "Catálogo");
  await expect(page.getByRole("heading", { level: 1, name: "Catálogo" })).toBeVisible();
  await imageLoaded(row(page, "Copa Rosinelda")); // seeded picture served from storage

  await page.getByRole("link", { name: "Nuevo producto" }).click();
  await page.getByLabel("Nombre").fill(name);
  await page.getByLabel("Categoría").selectOption({ label: "Copas" });
  await page.getByLabel("Precio (USD)").fill("3.90");
  await page.locator("#image").setInputFiles(PHOTO);
  await expect(page.getByRole("img", { name: "Vista previa de la foto" })).toBeVisible();
  await page.getByRole("button", { name: "Crear producto" }).click();

  await expect(page).toHaveURL(/\/admin\/catalogo$/);
  await expect(row(page, name).getByTestId("product-price")).toHaveText("$3.90");
  await imageLoaded(row(page, name)); // uploaded picture is served too

  await row(page, name).getByRole("link", { name: `Editar ${name}` }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await page.getByLabel("Precio (USD)").fill("4.25");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page).toHaveURL(/\/admin\/catalogo$/);
  await expect(row(page, name).getByTestId("product-price")).toHaveText("$4.25");

  await page.reload();
  await expect(row(page, name).getByTestId("product-price")).toHaveText("$4.25");
  await page.goto("/pos");
  await expect(posCard(page, name).getByTestId("pos-price")).toHaveText("$4.25");
});

test("admin deactivates and reactivates a product; the POS hides and shows it", async ({ page }, testInfo) => {
  const name = `Batido e2e ${testInfo.project.name} ${Date.now().toString(36)}`;
  await login(page, "admin");
  const listed = await browserFetch(page, "/api/catalog/categories", { method: "GET" });
  const bebidas = (listed.body.categories as { id: number; slug: string }[]).find((c) => c.slug === "bebidas")!;
  const res = await browserFetch(page, "/api/catalog/products", { method: "POST", json: { name, categoryId: bebidas.id, priceCents: 275 } });
  expect(res.status).toBe(201);
  const id = res.body.product.id as number;

  await page.goto("/pos");
  await expect(posCard(page, name)).toBeVisible();
  await expect(posCard(page, name).getByTestId("image-placeholder")).toBeVisible(); // no photo → brand placeholder

  await page.goto(`/admin/catalogo/${id}`);
  await page.getByRole("button", { name: "Desactivar producto" }).click();
  await expect(page.getByRole("button", { name: "Activar producto" })).toBeVisible();
  await page.goto("/pos");
  await expect(page.getByTestId("pos-product").first()).toBeVisible();
  await expect(posCard(page, name)).toHaveCount(0);
  await page.goto("/admin/catalogo");
  await expect(row(page, name).getByText("Inactivo")).toBeVisible(); // deactivated, not deleted

  await page.goto(`/admin/catalogo/${id}`);
  await page.getByRole("button", { name: "Activar producto" }).click();
  await expect(page.getByRole("button", { name: "Desactivar producto" })).toBeVisible();
  await page.goto("/pos");
  await expect(posCard(page, name)).toBeVisible();
});

test("an invalid price is explained in the form and nothing is created", async ({ page }) => {
  await login(page, "admin");
  await page.goto("/admin/catalogo/nuevo");
  await page.getByLabel("Nombre").fill("No se crea");
  await page.getByLabel("Precio (USD)").fill("4.555");
  await page.getByRole("button", { name: "Crear producto" }).click();
  await expect(page.locator("#priceCents-error")).toContainText("4.50");
  await expect(page).toHaveURL(/\/admin\/catalogo\/nuevo$/);
});

test("IVA is editable by the admin and the POS shows the new rate", async ({ page }) => {
  await login(page, "admin");
  await goToSection(page, "Ajustes");
  await expect(page.getByLabel("IVA (%)")).toHaveValue("15");
  await page.getByLabel("IVA (%)").fill("12");
  await expect(page.locator("#iva-example")).toHaveText("En una venta de $10.00, el IVA sería $1.20.");
  await page.getByRole("button", { name: "Guardar IVA" }).click();
  await expect(page.locator("#iva-message")).toHaveText("IVA guardado: 12 %.");
  await page.goto("/pos");
  await expect(page.getByTestId("pos-iva")).toHaveText("IVA vigente: 12 %");

  // Leave the shared e2e database as seeded (15 %) for the next tests and runs.
  await page.goto("/admin/ajustes");
  await page.getByLabel("IVA (%)").fill("15");
  await page.getByRole("button", { name: "Guardar IVA" }).click();
  await expect(page.locator("#iva-message")).toHaveText("IVA guardado: 15 %.");
});

test("the cashier sees catalogue pages as access denied", async ({ page }) => {
  await login(page, "cashier");
  for (const path of ["/admin/catalogo", "/admin/catalogo/nuevo", "/admin/catalogo/1", "/admin/catalogo/categorias", "/admin/ajustes"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: "Acceso denegado" }), path).toBeVisible();
    await expect(page.getByRole("button", { name: /Crear producto|Guardar/ })).toHaveCount(0);
  }
});

test("the cashier gets 403 from the catalogue and settings APIs by direct fetch, and nothing changes", async ({ page }) => {
  await login(page, "cashier");
  const before = await browserFetch(page, "/api/catalog/products", { method: "GET" });
  expect(before.status).toBe(200);
  const target = (before.body.products as { id: number; version: number; priceCents: number }[])[0];
  const iva = (await browserFetch(page, "/api/settings", { method: "GET" })).body.settings;

  const attempts = [
    browserFetch(page, "/api/catalog/products", { method: "POST", json: { name: "Intruso", categoryId: 1, priceCents: 1 } }),
    browserFetch(page, `/api/catalog/products/${target.id}`, { method: "PATCH", json: { expectedVersion: target.version, priceCents: 1 } }),
    browserFetch(page, `/api/catalog/products/${target.id}`, { method: "PATCH", json: { expectedVersion: target.version, active: false } }),
    browserFetch(page, "/api/catalog/categories", { method: "POST", json: { name: "Intrusa" } }),
    browserFetch(page, "/api/catalog/categories/1", { method: "PATCH", json: { active: false } }),
    browserFetch(page, "/api/catalog/images", { method: "POST", multipart: true }),
    browserFetch(page, "/api/catalog/products?scope=all", { method: "GET" }),
    browserFetch(page, "/api/settings", { method: "PUT", json: { ivaRateBp: 0, expectedVersion: iva.version } }),
  ];
  for (const res of await Promise.all(attempts)) {
    expect(res).toEqual({ status: 403, body: { error: { code: "FORBIDDEN", message: expect.any(String) } } });
  }

  const after = await browserFetch(page, `/api/catalog/products/${target.id}`, { method: "GET" });
  expect(after.body.product).toMatchObject({ priceCents: target.priceCents, version: target.version, active: true });
  expect((await browserFetch(page, "/api/settings", { method: "GET" })).body.settings).toEqual(iva);
});

for (const role of ["admin", "cashier"] as const) {
  test(`the header shows the ${role}'s name and role on every screen size`, async ({ page }) => {
    await login(page, role);
    await expect(page.getByTestId("user-name").filter({ visible: true })).toBeVisible();
    await expect(page.getByTestId("user-name").filter({ visible: true })).toHaveText(E2E_USERS[role].name);
    await expect(page.getByTestId("user-role").filter({ visible: true })).toBeVisible();
    await expect(page.getByTestId("user-role").filter({ visible: true })).toHaveText(role === "admin" ? "Administrador" : "Cajero");
    await expect(page.getByRole("button", { name: "Salir" })).toBeVisible();
  });
}
