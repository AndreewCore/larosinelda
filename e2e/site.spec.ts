import { expect, test, type Locator, type Page } from "@playwright/test";
import { E2E_USERS } from "./support/users";

// Phase 7 (M8): the public site needs no login, shows only what the database
// holds and follows the panel: a price, a promotion or the shop's information
// changed by the administrator appears on the next visit. Everything is
// noindex (D-031). The e2e database persists between runs, so every record
// created here has a unique name and shop changes are put back.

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
const siteProduct = (page: Page, name: string) => page.locator(`[data-testid="site-product"][data-product="${name}"]`);
const sitePromotion = (page: Page, title: string) => page.locator(`[data-testid="site-promotion"][data-promotion="${title}"]`);
const unique = (label: string, project: string) => `${label} ${project} ${Date.now().toString(36)}`;

/** No horizontal scroll: the page fits the viewport (desktop and Pixel 7). */
async function expectNoOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

test("the public site opens without login, shows the seeded shop data and hides what is unknown", async ({ page }) => {
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  expect(response?.headers()["x-robots-tag"]).toBe("noindex, nofollow");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1, name: "La Rosinelda" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Carta" })).toBeVisible();
  await expect(page.getByTestId("site-product").first()).toBeVisible();
  await expect(siteProduct(page, "Copa Rosinelda").getByTestId("site-price")).toHaveText(/^\$\d+\.\d{2}$/);

  const contact = page.locator("#contacto");
  await expect(contact.getByTestId("contact-address")).toContainText("Bartolomé García 345");
  await expect(contact.getByTestId("contact-hours")).toContainText("Cierra a las 19:00");
  await expect(contact.getByRole("link", { name: "(06) 264-0108" })).toHaveAttribute("href", "tel:062640108");
  await expect(contact.getByTestId("social-facebook")).toHaveAttribute("href", "https://www.facebook.com/rosineldaec/");
  for (const hidden of ["contact-whatsapp", "contact-email", "social-instagram", "social-tiktok"]) await expect(page.getByTestId(hidden)).toHaveCount(0);

  await expect(page.getByTestId("demo-notice")).toHaveText("Sitio de demostración (VibeThon 2026). Precios ilustrativos");
  await expect(page.locator("html")).toHaveAttribute("lang", "es-EC");
  await expectNoOverflow(page);
});

test("SEO: noindex in the page and the header, robots.txt only blocks private areas, no sitemap, JSON-LD and OG image", async ({ page, request }) => {
  await page.goto("/");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
  await expect(page.locator('meta[property="og:locale"]')).toHaveAttribute("content", "es_EC");
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute("content", "summary_large_image");
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(1);
  const jsonLd = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent()) ?? "{}");
  expect(jsonLd).toMatchObject({ "@type": "IceCreamShop", name: "La Rosinelda", telephone: "(06) 264-0108" });
  expect(jsonLd).not.toHaveProperty("email");

  const robots = await request.get("/robots.txt");
  const text = await robots.text();
  expect(text).toContain("Allow: /");
  for (const path of ["/admin", "/pos", "/login", "/api"]) expect(text).toContain(`Disallow: ${path}`);
  expect(text).not.toMatch(/Disallow: \/\s*$/m);
  expect(text).not.toContain("Sitemap");
  expect((await request.get("/sitemap.xml")).status()).toBe(404);

  for (const path of ["/login", "/api/auth/session", "/robots.txt"]) {
    expect((await request.get(path)).headers()["x-robots-tag"], path).toBe("noindex, nofollow");
  }
  const og = await request.get(page.url().replace(/\/$/, "") + "/opengraph-image");
  expect(og.status()).toBe(200);
  expect(og.headers()["content-type"]).toBe("image/png");
});

test("a price changed in the panel shows on the public site", async ({ page }, testInfo) => {
  const name = unique("Copa sitio", testInfo.project.name);
  await login(page, "admin");
  const categories = (await browserFetch(page, "/api/catalog/categories", { method: "GET" })).body.categories as { id: number; slug: string }[];
  const copas = categories.find((c) => c.slug === "copas")!;
  const created = await browserFetch(page, "/api/catalog/products", { method: "POST", json: { name, categoryId: copas.id, priceCents: 390 } });
  expect(created.status).toBe(201);

  await page.goto("/");
  await expect(siteProduct(page, name).getByTestId("site-price")).toHaveText("$3.90");

  await page.goto(`/admin/catalogo/${created.body.product.id}`);
  await page.getByLabel("Precio (USD)").fill("4.35");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page).toHaveURL(/\/admin\/catalogo$/);

  await page.goto("/");
  await expect(siteProduct(page, name).getByTestId("site-price")).toHaveText("$4.35");
});

test("a promotion created in the panel shows on the site and leaves it when deactivated", async ({ page }, testInfo) => {
  const title = unique("Promo", testInfo.project.name);
  await login(page, "admin");
  await shown(page.getByRole("link", { name: "Promociones" })).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Promociones" })).toBeVisible();
  await page.getByRole("link", { name: "Nueva promoción" }).click();
  await page.getByLabel("Título").fill(title);
  await page.getByLabel("Descripción (opcional)").fill("Dos copas por el precio de una.");
  await page.getByRole("button", { name: "Crear promoción" }).click();
  await expect(page).toHaveURL(/\/admin\/promociones$/);
  const row = page.locator(`[data-testid="promotion-row"][data-promotion="${title}"]`);
  await expect(row.getByTestId("promotion-status")).toHaveText("En el sitio");
  await expectNoOverflow(page);

  await page.goto("/");
  await expect(sitePromotion(page, title)).toContainText("Dos copas por el precio de una.");

  await page.goto("/admin/promociones");
  await row.getByRole("button", { name: `Desactivar ${title}` }).click();
  await expect(row.getByTestId("promotion-status")).toHaveText("Inactiva");
  await page.goto("/");
  await expect(sitePromotion(page, title)).toHaveCount(0);
});

/** Seeded values this spec edits (src/db/seed-site.ts); put back even if an assertion fails. */
const SEEDED = { tagline: "Heladería, cafetería y frutería en Ibarra desde 1988", phone: "(06) 264-0108" };

/** Restores the seeded tagline and phone through the API, with the current concurrency token. */
async function restoreShopInfo(page: Page) {
  const { shopInfo } = (await browserFetch(page, "/api/site/shop-info", { method: "GET" })).body;
  const { updatedAt, ...fields } = shopInfo;
  const res = await browserFetch(page, "/api/site/shop-info", { method: "PUT", json: { ...fields, ...SEEDED, expectedUpdatedAt: updatedAt } });
  expect(res.status).toBe(200);
}

test("the shop's information edited in the panel shows on the site; a cleared field disappears", async ({ page }, testInfo) => {
  const tagline = unique("Frase", testInfo.project.name);
  await login(page, "admin");
  try {
    await shown(page.getByRole("link", { name: "Sitio" })).first().click();
    await expect(page.getByRole("heading", { level: 1, name: "Sitio público" })).toBeVisible();
    await expectNoOverflow(page);

    await page.getByLabel("Frase de presentación").fill(tagline);
    await page.getByLabel("Teléfono").fill("");
    await page.getByRole("button", { name: "Guardar información" }).click();
    await expect(page.locator("#shop-info-message")).toContainText("Información guardada");

    await page.goto("/");
    await expect(page.getByText(tagline)).toBeVisible();
    await expect(page.getByRole("link", { name: "Llamar" })).toHaveCount(0);
    await expect(page.getByTestId("contact-phone")).toHaveCount(0);
  } finally {
    await restoreShopInfo(page);
  }
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Llamar" })).toBeVisible();
  await expect(page.getByText(SEEDED.tagline)).toBeVisible();
});

test("the cashier cannot edit the site or promotions: «Acceso denegado» and 403 from the API", async ({ page }) => {
  await login(page, "cashier");
  for (const path of ["/admin/sitio", "/admin/promociones", "/admin/promociones/nuevo"]) {
    await page.goto(path);
    await expect(shown(page.getByRole("heading", { level: 1, name: "Acceso denegado" })), path).toBeVisible();
  }
  await expect(page.getByLabel("Frase de presentación")).toHaveCount(0);
  const before = await (await page.request.get("/")).text();
  expect((await browserFetch(page, "/api/site/shop-info", { method: "GET" })).status).toBe(403);
  expect((await browserFetch(page, "/api/site/shop-info", { method: "PUT", json: { expectedUpdatedAt: 1, name: "Hackeada" } })).status).toBe(403);
  expect((await browserFetch(page, "/api/promotions", { method: "POST", json: { title: "Promo del cajero" } })).status).toBe(403);
  expect((await browserFetch(page, "/api/promotions/1", { method: "PATCH", json: { expectedUpdatedAt: 1, active: false } })).status).toBe(403);
  expect((await browserFetch(page, "/api/site/images", { method: "POST" })).status).toBe(403);
  const after = await (await page.request.get("/")).text();
  expect(after).not.toContain("Hackeada");
  expect(after).not.toContain("Promo del cajero");
  expect(before).toContain("La Rosinelda");
});
