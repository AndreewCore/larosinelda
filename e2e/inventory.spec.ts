import { expect, test, type Page } from "@playwright/test";
import { E2E_USERS } from "./support/users";

// Phase 3 (M5): inventory and recipes, on desktop and Pixel 7. The e2e
// database persists between runs, so every supply or product created here has
// a unique name and each test leaves its supplies above their minimum.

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

/**
 * Low-stock entries actually on screen. Next keeps recently visited routes
 * mounted but hidden (React Activity), so the same test id can exist twice.
 */
const lowItem = (page: Page, name: string) =>
  page.locator(`[data-testid="low-stock-item"][data-supply="${name}"]`).filter({ visible: true });

const unique = (label: string, project: string) => `${label} ${project} ${Date.now().toString(36)}`;

/** Creates a supply through the "Nuevo insumo" form and waits for its page. */
async function createSupply(page: Page, name: string, { unit, min, initial }: { unit: string; min: string; initial: string }) {
  await page.goto("/admin/inventario/nuevo");
  await page.getByLabel("Nombre del insumo").fill(name);
  await page.getByLabel("Unidad").selectOption({ label: unit });
  await page.getByLabel("Stock mínimo").fill(min);
  await page.getByLabel("Stock inicial").fill(initial);
  await page.getByRole("button", { name: "Crear insumo" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

/** Registers an entry on the open supply page and waits for the new history row. */
async function registerEntry(page: Page, quantity: string, reason: string) {
  const rows = page.getByTestId("movement-row");
  const before = await rows.count();
  await page.getByLabel(/^Cantidad/).fill(quantity);
  await page.getByLabel("Motivo").fill(reason);
  await page.getByRole("button", { name: "Registrar ingreso" }).click();
  await expect(rows).toHaveCount(before + 1);
}

test("admin registers an entry and sees it at the top of the history", async ({ page }, testInfo) => {
  const name = unique("Manjar e2e", testInfo.project.name);
  await login(page, "admin");
  await page.getByRole("link", { name: "Inventario" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Inventario" })).toBeVisible();
  await expect(page.locator('[data-testid="supply-row"][data-supply="Hielo"]')).toBeVisible(); // seeded

  await createSupply(page, name, { unit: "gramos (g)", min: "100", initial: "500" });
  await expect(page.getByTestId("movement-row")).toHaveCount(1);
  await expect(page.getByTestId("movement-row").first()).toHaveAttribute("data-type", "INITIAL");

  await registerEntry(page, "250", "Compra e2e");
  const latest = page.getByTestId("movement-row").first();
  await expect(latest).toHaveAttribute("data-type", "IN");
  await expect(latest).toContainText("+250 g");
  await expect(latest).toContainText("750 g");
  await expect(latest).toContainText("Compra e2e");
  await expect(latest).toContainText(E2E_USERS.admin.name);
  await expect(page.getByTestId("supply-stock")).toHaveText("750 g");

  // Invalid quantities are explained and record nothing.
  await page.getByLabel(/^Cantidad/).fill("2.5");
  await page.getByLabel("Motivo").fill("Compra");
  await page.getByRole("button", { name: "Registrar ingreso" }).click();
  await expect(page.getByText(/cantidad entera mayor que cero/)).toBeVisible();
  await expect(page.getByTestId("movement-row")).toHaveCount(2);

  await page.reload();
  await expect(page.getByTestId("movement-row")).toHaveCount(2);
});

test("the low-stock alert appears on the panel when a supply reaches its minimum and clears after an entry", async ({ page }, testInfo) => {
  const name = unique("Canela e2e", testInfo.project.name);
  await login(page, "admin");
  await expect(page.getByTestId("low-stock-alert")).toBeVisible();
  await expect(lowItem(page, "Canasta de waffle")).toBeVisible(); // seeded low

  await createSupply(page, name, { unit: "unidades (u.)", min: "5", initial: "20" });
  await page.goto("/admin");
  await expect(lowItem(page, name)).toHaveCount(0);

  // Raise the minimum to the current stock: actual ≤ mínimo.
  await page.goto("/admin/inventario");
  await page.locator(`[data-testid="supply-row"][data-supply="${name}"]`).getByRole("link", { name }).click();
  await page.getByLabel("Stock mínimo").fill("20");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.getByTestId("low-stock-badge").filter({ visible: true })).toBeVisible();

  await page.getByRole("link", { name: "Panel" }).click();
  const item = lowItem(page, name);
  await expect(item).toBeVisible();
  await expect(item).toContainText("20 u. (mínimo 20 u.)");

  await item.getByRole("link", { name }).click();
  await registerEntry(page, "10", "Reposición e2e");
  await expect(page.getByTestId("low-stock-badge").filter({ visible: true })).toHaveCount(0);
  await page.goto("/admin");
  await expect(lowItem(page, name)).toHaveCount(0);
});

test("admin edits a product's recipe and it persists", async ({ page }, testInfo) => {
  const productName = unique("Copa receta e2e", testInfo.project.name);
  await login(page, "admin");
  const categories = (await browserFetch(page, "/api/catalog/categories", { method: "GET" })).body.categories as { id: number; slug: string }[];
  const created = await browserFetch(page, "/api/catalog/products", {
    method: "POST",
    json: { name: productName, categoryId: categories.find((c) => c.slug === "copas")!.id, priceCents: 300 },
  });
  expect(created.status).toBe(201);
  const product = created.body.product as { id: number; version: number };

  await page.goto(`/admin/catalogo/${product.id}`);
  await page.getByRole("link", { name: "Editar receta" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Receta: ${productName}` })).toBeVisible();
  await expect(page.getByText("Sin receta")).toBeVisible();

  await page.getByRole("button", { name: "Agregar insumo" }).click();
  await page.getByLabel("Insumo 1", { exact: true }).selectOption({ label: "Helado de vainilla" });
  await page.getByLabel(/^Cantidad/).first().fill("160");
  await page.getByRole("button", { name: "Agregar insumo" }).click();
  await page.getByLabel("Insumo 2", { exact: true }).selectOption({ label: "Copa desechable" });
  await page.getByLabel(/^Cantidad/).nth(1).fill("1");
  await page.getByRole("button", { name: "Guardar receta" }).click();
  await expect(page.getByText("Receta guardada.")).toBeVisible();

  await page.reload();
  await expect(page.getByTestId("recipe-line")).toHaveCount(2);
  const saved = (await browserFetch(page, `/api/inventory/recipes/${product.id}`, { method: "GET" })).body.recipe;
  expect(saved.items.map((i: { supplyName: string; quantity: number }) => [i.supplyName, i.quantity])).toEqual([
    ["Copa desechable", 1],
    ["Helado de vainilla", 160],
  ]);
  expect(saved.product.version).toBe(product.version + 1); // a recipe change bumps the product version (D-011)

  // A fraction is refused before anything is sent.
  await page.getByLabel(/^Cantidad/).first().fill("0.5");
  await page.getByRole("button", { name: "Guardar receta" }).click();
  await expect(page.getByText(/debe ser un número entero mayor que cero/)).toBeVisible();
});

test("the cashier sees inventory and recipe pages as access denied", async ({ page }) => {
  await login(page, "cashier");
  for (const path of ["/admin/inventario", "/admin/inventario/nuevo", "/admin/inventario/1", "/admin/catalogo/1/receta"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Acceso denegado" }), path).toBeVisible();
    await expect(page.getByRole("button", { name: /Registrar ingreso|Guardar receta|Crear insumo/ })).toHaveCount(0);
  }
});

test("the cashier gets 403 from every inventory write by direct fetch, and nothing changes", async ({ page }) => {
  await login(page, "cashier");
  const before = await browserFetch(page, "/api/inventory/supplies", { method: "GET" });
  expect(before.status).toBe(200); // consulting is allowed (D-020)
  const supply = (before.body.supplies as { id: number; version: number; lastMovementSeq: number }[])[0];
  const writes: [string, string, unknown][] = [
    ["/api/inventory/supplies", "POST", { name: "Intruso", unit: "g", minStock: 0, initialQty: 999 }],
    [`/api/inventory/supplies/${supply.id}`, "PATCH", { expectedVersion: supply.version, minStock: 999_999 }],
    [`/api/inventory/supplies/${supply.id}/entries`, "POST", { expectedSeq: supply.lastMovementSeq, quantity: 999, reason: "Intento" }],
    ["/api/inventory/recipes/1", "PUT", { expectedVersion: 1, items: [] }],
  ];
  for (const [path, method, json] of writes) {
    const res = await browserFetch(page, path, { method, json });
    expect(res, `${method} ${path}`).toEqual({ status: 403, body: { error: { code: "FORBIDDEN", message: expect.any(String) } } });
  }
  expect(await browserFetch(page, "/api/inventory/supplies", { method: "GET" })).toEqual(before);
});
