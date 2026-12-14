import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { E2E_USERS } from "./support/users";

// Phase 11 (D-038): «Arma tu helado», the step-by-step ice cream builder of
// the public site, a section of the home page since D-039 (/arma-tu-helado
// redirects to /#arma-tu-helado). Every option and price comes from the catalogue: a price
// or an activation changed in the panel shows on the next visit. It ends with
// «Así queda tu helado · Pídelo así en la caja»: no cart, no online order, no
// order number, no customer account. Desktop and Pixel 7.

type CatalogProduct = { id: number; name: string; priceCents: number; version: number; active: boolean; categoryId: number };

async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Correo").fill(E2E_USERS.admin.email);
  await page.getByLabel("Contraseña").fill(E2E_USERS.admin.password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

/** Same-origin fetch from the page with the session cookie. */
function browserFetch(page: Page, path: string, init: { method: string; json?: unknown }) {
  return page.evaluate(
    async ({ path, init }) => {
      const res = await fetch(path, {
        method: init.method,
        headers: init.json === undefined ? undefined : { "content-type": "application/json" },
        body: init.json === undefined ? undefined : JSON.stringify(init.json),
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    },
    { path, init },
  );
}

/** Every catalogue product (admin API), by name. */
async function catalog(page: Page): Promise<Map<string, CatalogProduct>> {
  const { body } = await browserFetch(page, "/api/catalog/products?scope=all", { method: "GET" });
  return new Map((body.products as CatalogProduct[]).map((p) => [p.name, p]));
}

/** Changes one product through the panel's API with its current version. */
async function patchProduct(page: Page, name: string, patch: Partial<Pick<CatalogProduct, "priceCents" | "active">>) {
  const product = (await catalog(page)).get(name)!;
  const res = await browserFetch(page, `/api/catalog/products/${product.id}`, { method: "PATCH", json: { expectedVersion: product.version, ...patch } });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return product;
}

const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;
const option = (page: Page, name: string) => page.getByTestId("builder-option").filter({ hasText: name });
const total = (page: Page) => page.getByTestId("builder-total");
const next = (page: Page) => page.getByRole("button", { name: /^(Siguiente|Ver cómo queda)/ });
// Level 3 since D-039: the section's «Arma tu helado» is the h2 under the home page's h1.
const stepTitle = (page: Page) => page.getByTestId("builder-step").getByRole("heading", { level: 3 });
const builder = (page: Page) => page.locator("#arma-tu-helado");

/** The home page, loaded afresh, scrolled to the builder's section. */
async function openBuilder(page: Page) {
  const onHome = page.url() !== "about:blank" && new URL(page.url()).pathname === "/";
  await page.goto("/#arma-tu-helado");
  if (onHome) await page.reload(); // from the home page, going to a hash does not load the page again
  await expect(builder(page).getByTestId("builder-stage")).toBeVisible();
}

/** No horizontal scroll (desktop and Pixel 7). */
async function expectNoOverflow(page: Page, label: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, label).toBeLessThanOrEqual(0);
}

async function expectNoAxeViolations(page: Page, label: string) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(
    violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`),
    label,
  ).toEqual([]);
}

/** Pictures only from our own origin (D-035): the builder's pieces are files of the site. */
async function expectOwnImages(page: Page) {
  const origin = new URL(page.url()).origin;
  const sources = await page.evaluate(() => [...document.images].map((img) => img.currentSrc || img.src));
  expect(sources.length).toBeGreaterThan(0);
  for (const src of sources) expect(new URL(src).origin, src).toBe(origin);
  await expect(page.locator("iframe, embed, object")).toHaveCount(0);
}

const shown = (l: Locator) => l.filter({ visible: true });

test("the builder is a section of the home page right after the hero; the header, the drawer and the old URL lead to it (D-039)", async ({ page }, testInfo) => {
  await page.goto("/");
  await expect(page.getByTestId("hero-builder")).toHaveAttribute("href", "/#arma-tu-helado");
  // D-039: the bento is gone (its section became the promotions); the header's red button takes its place here.
  await expect(page.getByTestId("header-builder")).toHaveAttribute("href", "/#arma-tu-helado");
  // Order of the home page: the hero, then the builder.
  const sections = await page.locator("main section").evaluateAll((els) => els.map((el) => el.id || el.getAttribute("aria-labelledby")));
  expect(sections.indexOf("arma-tu-helado")).toBe(1);
  await expect(builder(page).getByRole("heading", { level: 2 })).toHaveText("Arma tu helado");

  await page.goto("/carta");
  if (testInfo.project.name === "mobile") {
    await shown(page.getByTestId("nav-drawer-trigger")).click();
    await page.getByTestId("nav-drawer").getByRole("link", { name: "Arma tu helado" }).click();
  } else {
    await page.getByTestId("header-builder").click();
  }
  await expect(page).toHaveURL(/\/#arma-tu-helado$/);
  await expect(builder(page).getByTestId("builder-stage")).toBeInViewport();

  // Permanent redirect from the old page, to the section.
  const res = await page.request.get("/arma-tu-helado", { maxRedirects: 0 });
  expect(res.status()).toBe(308);
  expect(res.headers().location).toBe("/#arma-tu-helado");
  await page.goto("/arma-tu-helado");
  await expect(page).toHaveURL(/\/#arma-tu-helado$/);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
});

test("step by step with the live price from the catalogue, ending in the summary to order at the till", async ({ page }) => {
  await login(page);
  const products = await catalog(page);
  const price = (name: string) => products.get(name)!.priceCents;

  await openBuilder(page);
  await expect(stepTitle(page)).toHaveText("Elige la base");
  // Every base of the builder is a product of the catalogue, with its price.
  for (const name of ["Cono simple", "Cono doble", "Cono triple", "Canasta de waffle", "Vaso de helado", "Copa de cristal"]) {
    await expect(option(page, name)).toContainText(usd(price(name)));
  }
  await expect(total(page)).toHaveText(usd(price("Cono simple")));

  await option(page, "Copa de cristal").click();
  await expect(total(page)).toHaveText(usd(price("Copa de cristal")));
  await next(page).click();
  await expect(stepTitle(page)).toHaveText("Elige el sabor de cada bola");
  await expect(stepTitle(page)).toBeFocused();
  await expect(page.getByRole("group", { name: /^Bola/ })).toHaveCount(3); // the glass holds three scoops
  await expect(page.getByRole("group", { name: /^Bola/ }).first().getByTestId("builder-option")).toHaveCount(8); // the eight flavours
  // Each scoop is named where the picture puts it (the prototype's where()).
  await expect(page.getByRole("group", { name: /^Bola/ })).toHaveText([/^Bola 1 · izquierda/, /^Bola 2 · derecha/, /^Bola 3 · arriba, al centro/]);
  await page.getByRole("group", { name: "Bola 1 · izquierda" }).getByText("Mora").click();
  await expect(total(page)).toHaveText(usd(price("Copa de cristal"))); // scoops are included in the base

  await next(page).click();
  await option(page, "Salsa de frutilla").click();
  await next(page).click();
  await option(page, "Kiwi picado").click();
  await option(page, "Barquillo").click();
  await next(page).click();
  await option(page, "Crema con chocolate").click();
  await next(page).click();
  await option(page, "Cereza").click();
  const expected = ["Copa de cristal", "Salsa de frutilla", "Kiwi picado", "Barquillo", "Crema con chocolate", "Cereza"].reduce((n, name) => n + price(name), 0);
  await expect(total(page)).toHaveText(usd(expected));
  await expect(page.getByTestId("builder-stage")).toHaveAttribute("aria-label", /Copa de cristal de Mora/);
  await expect(page.getByTestId("builder-stage").locator("img")).toHaveCount(2 + 3 + 1 + 2 + 1 + 1); // glass and its front wall, 3 scoops, sauce, 2 toppings, crown, cherry
  // The two lower scoops are clipped at the rim with a CSS mask, the front wall has the rim cut out (D-039).
  const stage = page.getByTestId("builder-stage");
  await expect(stage.locator('img[data-masked="rim"]')).toHaveCount(2);
  await expect(stage.locator('img[data-masked="sheen"]')).toHaveCount(1);
  const masks = await stage.locator("img[data-masked]").evaluateAll((imgs) => imgs.map((img) => getComputedStyle(img).maskImage || getComputedStyle(img).getPropertyValue("-webkit-mask-image")));
  for (const m of masks) expect(m).toContain("gradient");
  await expect(stage.getByTestId("builder-shadow")).toBeAttached();

  await next(page).click();
  const summary = page.getByTestId("builder-summary");
  await expect(summary.getByRole("heading", { level: 3 })).toHaveText("Así queda tu helado");
  await expect(summary).toContainText("Pídelo así en la caja");
  await expect(summary.getByTestId("builder-line")).toHaveCount(6); // base, sauce, two toppings, crown and cherry: what the cashier rings up
  await expect(summary.getByTestId("builder-line").first()).toContainText("Mora");
  await expect(page.getByTestId("builder-summary-total")).toHaveText(usd(expected));
  // No cart, no online order, no order number, no account.
  const text = await page.locator("main").innerText();
  expect(text).not.toMatch(/carrito|agregar|añadir|N\.º|n[uú]mero de pedido|pedido n|pagar|iniciar sesi[oó]n|crear cuenta/i);
  await expect(page.locator("main form")).toHaveCount(0);
  await expectOwnImages(page);

  await page.getByRole("button", { name: "Empezar de nuevo" }).click();
  await expect(stepTitle(page)).toHaveText("Elige la base");
  await expect(total(page)).toHaveText(usd(price("Cono simple")));
});

test("a price changed in the panel shows in the builder, and a product deactivated there leaves it", async ({ page }) => {
  await login(page);
  const original = await patchProduct(page, "Cono doble", { priceCents: 215 });
  await patchProduct(page, "Frambuesa", { active: false });
  try {
    await openBuilder(page);
    await expect(option(page, "Cono doble")).toContainText("$2.15");
    await option(page, "Cono doble").click();
    await expect(total(page)).toHaveText("$2.15");
    for (let i = 0; i < 3; i++) await next(page).click(); // sabores, salsa, toppings
    await expect(stepTitle(page)).toHaveText("Agrega toppings");
    await expect(option(page, "Kiwi picado")).toBeVisible();
    await expect(option(page, "Frambuesa")).toHaveCount(0);
  } finally {
    await patchProduct(page, "Cono doble", { priceCents: original.priceCents });
    await patchProduct(page, "Frambuesa", { active: true });
  }
  await openBuilder(page);
  await expect(option(page, "Cono doble")).toContainText(usd(original.priceCents));
});

test("keyboard: options are radios and checkboxes, and each new step takes the focus", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "mobile", "keyboard flow checked on desktop");
  await openBuilder(page);
  const bases = page.getByRole("group", { name: "Base" }).getByRole("radio");
  await expect(bases).toHaveCount(6);
  await bases.first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(bases.nth(1)).toBeChecked();
  await expect(total(page)).not.toHaveText("");
  await page.getByRole("navigation", { name: "Pasos" }).getByRole("button", { name: /Toppings/ }).click();
  await expect(stepTitle(page)).toBeFocused();
  const chips = page.getByRole("checkbox", { name: /Chispas de colores/ });
  await chips.focus();
  await page.keyboard.press("Space");
  await expect(chips).toBeChecked();
  await expect(page.getByRole("navigation", { name: "Pasos" }).getByRole("button", { name: /Toppings/ })).toHaveAttribute("aria-current", "step");
});

test("every step fits the screen and passes axe; with reduced motion nothing slides or animates", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openBuilder(page);
  const steps = page.getByRole("navigation", { name: "Pasos" }).getByRole("button");
  const count = await steps.count();
  for (let i = 0; i < count; i++) {
    await steps.nth(i).click();
    await expect(steps.nth(i)).toHaveAttribute("aria-current", "step");
    await expectNoOverflow(page, `step ${i + 1} on ${testInfo.project.name}`);
    await expectNoAxeViolations(page, `step ${i + 1}`);
  }
  const motion = await page.getByTestId("builder-stage").locator("img").evaluateAll((imgs) =>
    imgs.map((img) => {
      const style = getComputedStyle(img);
      return { animation: style.animationName, transition: style.transitionDuration };
    }),
  );
  for (const m of motion) expect(m).toEqual({ animation: "none", transition: "0s" });

  // The sticky picture with its total fits the screen (small viewport units, never 100vh): a third of a phone, all of a short laptop.
  const picture = (await page.getByTestId("builder-picture").boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(picture.height).toBeLessThanOrEqual(testInfo.project.name === "mobile" ? viewport.height * 0.4 : viewport.height - 24);
});

test("with motion allowed, a new piece drops in", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await openBuilder(page);
  const names = await page.getByTestId("builder-stage").locator("img").evaluateAll((imgs) => imgs.map((img) => getComputedStyle(img).animationName));
  expect(names.every((n) => n !== "none")).toBe(true);
});

test("the menu, the POS and the panel show the builder's illustrations as product pictures, whole and from our own origin", async ({ page }) => {
  const card = (name: string) => page.locator(`[data-testid="site-product"][data-product="${name}"]`);
  await page.goto("/carta");
  for (const name of ["Mora", "Cereza", "Cono triple"]) {
    const img = card(name).locator("img[data-illustration]");
    await expect(img, name).toBeVisible();
    await expect(img).toHaveCSS("object-fit", "contain");
    const src = await img.evaluate((i) => (i as HTMLImageElement).src); // resolved URL, even before a lazy image loads
    expect(new URL(src).origin).toBe(new URL(page.url()).origin);
    expect(src).toContain("/catalog/seed/illustrations/");
  }
  await expect(card("Fruta picada")).toHaveCount(0); // retired: no illustration, and fresa, kiwi and frambuesa are offered
  await expect(card("Copa Frisky").locator("img")).toHaveCSS("object-fit", "cover"); // the client's photos do not change
  await expectOwnImages(page);
  await expectNoOverflow(page, "/carta");

  await login(page);
  await page.goto("/admin/catalogo");
  await expect(page.locator("img[data-illustration]").first()).toBeVisible();
  await page.goto("/pos");
  await expect(page.locator('[data-testid="pos-product"][data-product="Mora"] img[data-illustration]').filter({ visible: true })).toBeVisible();
  await expectNoOverflow(page, "/pos");
});
