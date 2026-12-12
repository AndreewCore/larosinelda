import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_USERS } from "./support/users";

// Phase 8 (R6, D-032): uploads from the real forms of the catalogue and the
// site. A valid photo is stored and previewed; a file that is not an image, a
// damaged one and one over 4 MB show their message; a network failure says
// so; and a failed save after a good upload leaves the form usable. The e2e
// server stores files locally (D-022), never in a real Blob store.

const PHOTO = resolve("assets/images/products/copa-mix/p1146137-480.webp");
const photoBytes = readFileSync(PHOTO);
const NOT_AN_IMAGE = { name: "foto.png", mimeType: "image/png", buffer: Buffer.from("hola: esto no es una imagen") };
/** Real WebP header, missing most of its data. */
const DAMAGED = { name: "danada.webp", mimeType: "image/webp", buffer: photoBytes.subarray(0, Math.floor(photoBytes.length * 0.6)) };
const OVER_4_MB = { name: "grande.jpg", mimeType: "image/jpeg", buffer: Buffer.alloc(4 * 1024 * 1024 + 1, 0xff) };

const MSG = {
  type: "Solo se aceptan imágenes JPEG, PNG o WebP.",
  damaged: "No se pudo leer la imagen: el archivo está dañado o incompleto.",
  size: "La imagen supera el máximo de 4 MB.",
  network: "No hay conexión con el servidor. Revisa tu red e intenta de nuevo.",
};

/** Logs in as the administrator through the form. */
async function loginAdmin(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Correo").fill(E2E_USERS.admin.email);
  await page.getByLabel("Contraseña").fill(E2E_USERS.admin.password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

test("catalogue: bad files show their message, a network failure says so, and a failed save keeps the form", async ({ page }, testInfo) => {
  const name = `Foto e2e ${testInfo.project.name} ${Date.now().toString(36)}`;
  await loginAdmin(page);
  await page.goto("/admin/catalogo/nuevo");
  const file = page.locator("#image");
  const preview = page.getByRole("img", { name: "Vista previa de la foto" });

  // The first pick can land before hydration attaches the handler; retry until the form reacts.
  await expect(async () => {
    await file.setInputFiles(NOT_AN_IMAGE);
    await expect(page.locator("#imageUrl-error")).toHaveText(MSG.type, { timeout: 2_000 });
  }).toPass();
  await file.setInputFiles(DAMAGED);
  await expect(page.locator("#imageUrl-error")).toContainText(MSG.damaged);
  await file.setInputFiles(OVER_4_MB);
  await expect(page.locator("#imageUrl-error")).toHaveText(MSG.size);

  await page.route("**/api/catalog/images", (route) => route.abort("internetdisconnected"));
  await file.setInputFiles(PHOTO);
  await expect(page.locator("#imageUrl-error")).toHaveText(MSG.network);
  await expect(page.getByRole("button", { name: "Subir foto" })).toBeEnabled();
  await page.unroute("**/api/catalog/images");

  await file.setInputFiles(PHOTO);
  await expect(page.locator("#imageUrl-error")).toHaveCount(0);
  await expect(preview).toHaveAttribute("src", /\/uploads\/catalog\/uploads\/[0-9a-f-]+\.webp/);

  // The photo is uploaded; now the save itself fails.
  await page.getByLabel("Nombre").fill(name);
  await page.getByLabel("Categoría").selectOption({ label: "Copas" });
  await page.getByLabel("Precio (USD)").fill("2.80");
  await page.route("**/api/catalog/products", (route) => (route.request().method() === "POST" ? route.abort("connectionreset") : route.fallback()));
  await page.getByRole("button", { name: "Crear producto" }).click();
  await expect(page.getByText(MSG.network)).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/catalogo\/nuevo$/);
  await expect(page.getByLabel("Nombre")).toHaveValue(name);
  await expect(page.getByLabel("Precio (USD)")).toHaveValue("2.80");
  await expect(preview).toHaveAttribute("src", /\/uploads\/catalog\/uploads\//);
  await expect(page.getByRole("button", { name: "Crear producto" })).toBeEnabled();

  // Back online, the same form saves the product with its photo.
  await page.unroute("**/api/catalog/products");
  await page.getByRole("button", { name: "Crear producto" }).click();
  await expect(page).toHaveURL(/\/admin\/catalogo$/);
  const row = page.locator(`[data-testid="product-row"][data-product="${name}"]`);
  await expect(row.getByTestId("product-price")).toHaveText("$2.80");
  await expect(row.locator("img")).toHaveAttribute("src", /\/uploads\/catalog\/uploads\//);
});

test("site: bad files show their message, a network failure says so, and a failed save keeps the form without saving", async ({ page }) => {
  await loginAdmin(page);
  await page.goto("/admin/sitio");
  const file = page.locator("#heroImage");
  const error = page.locator("#heroImage-error");
  const preview = page.getByRole("img", { name: "Vista previa: imagen de portada" });
  const seededSrc = await preview.getAttribute("src");
  const tagline = page.getByLabel("Frase de presentación");
  const seededTagline = await tagline.inputValue();

  await expect(async () => {
    await file.setInputFiles(NOT_AN_IMAGE);
    await expect(error).toHaveText(MSG.type, { timeout: 2_000 });
  }).toPass();
  await file.setInputFiles(DAMAGED);
  await expect(error).toContainText(MSG.damaged);
  await file.setInputFiles(OVER_4_MB);
  await expect(error).toHaveText(MSG.size);
  await expect(preview).toHaveAttribute("src", seededSrc!); // nothing replaced the cover

  await page.route("**/api/site/images", (route) => route.abort("internetdisconnected"));
  await file.setInputFiles(PHOTO);
  await expect(error).toHaveText(MSG.network);
  await page.unroute("**/api/site/images");

  await file.setInputFiles(PHOTO);
  await expect(error).toHaveCount(0);
  await expect(preview).toHaveAttribute("src", /\/uploads\/site\/uploads\/[0-9a-f-]+\.webp/);

  await page.route("**/api/site/shop-info", (route) => (route.request().method() === "PUT" ? route.abort("connectionreset") : route.fallback()));
  await page.getByRole("button", { name: "Guardar información" }).click();
  await expect(page.getByText(MSG.network)).toBeVisible();
  await expect(tagline).toHaveValue(seededTagline);
  await expect(preview).toHaveAttribute("src", /\/uploads\/site\/uploads\//);
  await expect(page.getByRole("button", { name: "Guardar información" })).toBeEnabled();
  await page.unroute("**/api/site/shop-info");

  // Nothing was saved: the stored cover is still the seeded one.
  await page.reload();
  await expect(preview).toHaveAttribute("src", seededSrc!);
});
