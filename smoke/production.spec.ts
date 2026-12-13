import { expect, test, type Locator, type Page } from "@playwright/test";
import { blobStoreHost } from "@/shared/images/adapters";
import { BRAND_FONT_URL } from "@/components/brand/brand-font";

// Smoke of a deployment (D-033). Credentials come from the environment
// (SMOKE_* or the SEED_* of .env.production.local), never from the repo.

type Role = "admin" | "cashier";

/** The staff account for `role`, or a skip when the environment does not provide it. */
function credentials(role: Role) {
  const prefix = role === "admin" ? "ADMIN" : "CASHIER";
  const email = process.env[`SMOKE_${prefix}_EMAIL`] ?? process.env[`SEED_${prefix}_EMAIL`];
  const password = process.env[`SMOKE_${prefix}_PASSWORD`] ?? process.env[`SEED_${prefix}_PASSWORD`];
  test.skip(!email || !password, `SMOKE_${prefix}_EMAIL / SMOKE_${prefix}_PASSWORD not set`);
  return { email: email!, password: password! };
}

/** Logs in through the real form and waits for the role's landing page. */
async function login(page: Page, role: Role) {
  const user = credentials(role);
  await page.goto("/login");
  await page.getByLabel("Correo").fill(user.email);
  await page.getByLabel("Contraseña").fill(user.password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(role === "admin" ? /\/admin$/ : /\/pos$/);
}

/** Closes the session so the smoke leaves no open session behind. */
async function logout(page: Page) {
  await shown(page.getByRole("button", { name: "Salir" })).first().click();
  await expect(page).toHaveURL(/\/login/);
}

/** Only what is on screen: Next keeps recently visited routes mounted but hidden. */
const shown = (l: Locator) => l.filter({ visible: true });

test("the public site responds and is noindex in the meta tag and the X-Robots-Tag header", async ({ page }) => {
  const res = await page.goto("/");
  expect(res?.status()).toBe(200);
  expect(res?.headers()["x-robots-tag"]).toContain("noindex");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("robots.txt is served, keeps staff areas out and lists no sitemap", async ({ request }) => {
  const res = await request.get("/robots.txt");
  expect(res.status()).toBe(200);
  const body = await res.text();
  for (const path of ["/admin", "/pos", "/login", "/api"]) expect(body).toContain(`Disallow: ${path}`);
  expect(body).not.toMatch(/sitemap/i);
});

test("/login loads", async ({ page }) => {
  const res = await page.goto("/login");
  expect(res?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1, name: "Ingreso del personal" })).toBeVisible();
});

test("the Myriad Pro font is served as WOFF2 with CORS from the project's own Blob store (D-018)", async ({ request, baseURL }) => {
  const ownHost = blobStoreHost(process.env.BLOB_STORE_ID);
  if (ownHost) expect(new URL(BRAND_FONT_URL).hostname).toBe(ownHost);
  // Browsers fetch fonts in CORS mode, with the site as Origin.
  const res = await request.get(BRAND_FONT_URL, { headers: { origin: new URL(baseURL!).origin } });
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toBe("font/woff2");
  expect(res.headers()["access-control-allow-origin"]).toBe("*");
});

test("a catalogue picture is served from the project's own Blob store", async ({ page, request }) => {
  await page.goto("/");
  const sources = await page.locator("img").evaluateAll((imgs) => imgs.map((img) => (img as HTMLImageElement).currentSrc || (img as HTMLImageElement).src));
  const ownHost = blobStoreHost(process.env.BLOB_STORE_ID);
  const blob = sources.filter((src) => {
    const host = new URL(src).hostname;
    return ownHost ? host === ownHost : host.endsWith(".public.blob.vercel-storage.com");
  });
  expect(blob.length, "pictures from the Blob store on the home page").toBeGreaterThan(0);
  const res = await request.get(blob[0]);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toMatch(/^image\//);
});

test("the ice cream builder is on the home page with a total in dollars and the cone drawn from the site's own origin; the old URL redirects to it (D-038, D-039; read only)", async ({ page, request }) => {
  const old = await request.get("/arma-tu-helado", { maxRedirects: 0 });
  expect(old.status()).toBe(308);
  expect(old.headers().location).toBe("/#arma-tu-helado");
  const res = await page.goto("/#arma-tu-helado");
  expect(res?.status()).toBe(200);
  const section = page.locator("#arma-tu-helado");
  await expect(section.getByRole("heading", { level: 2 })).toHaveText("Arma tu helado");
  await expect(section.getByTestId("builder-total")).toHaveText(/^\$\d+\.\d{2}$/);
  const cone = page.getByTestId("builder-stage").locator('img[data-piece="cono-0"]');
  await expect(cone).toBeVisible();
  const src = await cone.evaluate((img) => (img as HTMLImageElement).currentSrc || (img as HTMLImageElement).src);
  expect(new URL(src).origin).toBe(new URL(page.url()).origin);
  const picture = await request.get(src);
  expect(picture.status()).toBe(200);
  expect(picture.headers()["content-type"]).toBe("image/webp");
});

test("the admin logs in and opens /admin", async ({ page }) => {
  await login(page, "admin");
  await expect(page.getByRole("heading", { level: 1, name: "Panel de administración" })).toBeVisible();
  await logout(page);
});

test("the cashier logs in and opens /pos", async ({ page }) => {
  await login(page, "cashier");
  await expect(shown(page.getByRole("button", { name: /^Agregar / })).first()).toBeVisible();
  await logout(page);
});

// Writes to production: one cash sale of the cheapest visible product, then the
// admin voids it with a reason (stock returns; the invoice number stays used).
// Runs only with SMOKE_SALE=1, after the participant's explicit OK.
test("full test sale: cashier sells in cash, admin voids it", async ({ page, browser }) => {
  test.skip(process.env.SMOKE_SALE !== "1", "writes to production: set SMOKE_SALE=1 only with the participant's OK");
  await login(page, "cashier");
  await shown(page.getByRole("button", { name: /^Agregar / })).first().click();
  const total = (await shown(page.getByTestId("total-total")).textContent())!.replace(/[^0-9.]/g, "");
  await shown(page.getByLabel("Efectivo recibido (USD)")).fill(total);
  await shown(page.getByRole("button", { name: /^Cobrar/ })).click();
  const result = shown(page.getByTestId("sale-result"));
  await expect(result).toBeVisible();
  const number = (await result.getByTestId("invoice-number").textContent())!;
  expect(number).toMatch(/^\d{3}-\d{3}-\d{9}$/);
  await logout(page);

  const admin = await browser.newPage();
  await login(admin, "admin");
  await admin.goto(`/admin/facturas?number=${number}`);
  await shown(admin.getByTestId("invoice-row")).filter({ hasText: number }).getByRole("link", { name: number }).click();
  const form = shown(admin.getByTestId("void-form"));
  await form.getByLabel("Motivo de la anulación").fill("Venta de prueba del despliegue (smoke)");
  await form.getByTestId("void-submit").click();
  await expect(form.getByTestId("void-submit")).toHaveText(/Confirmar anulación/);
  await form.getByTestId("void-submit").click();
  await expect(shown(admin.getByTestId("void-done"))).toContainText("no hubo cobro");
  await logout(admin);
});
