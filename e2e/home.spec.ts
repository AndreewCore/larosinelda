import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { E2E_USERS } from "./support/users";

// Phase 11.1 (D-039), delivery B: the home page in its new order (video hero,
// builder, live promotions, menu teaser), the header on a 1fr auto 1fr grid
// with the capsule truly centred, the contact in the footer and WhatsApp as a
// floating button that covers neither the video's pause nor the builder's
// total. Desktop and Pixel 7.

type Promotion = { id: number; title: string; active: boolean; updatedAt: number };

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

/** Turns a promotion on or off through the panel's API with its current token. */
async function setActive(page: Page, id: number, active: boolean) {
  const { body } = await browserFetch(page, `/api/promotions/${id}`, { method: "GET" });
  const current = (body.promotion ?? body) as Promotion;
  const res = await browserFetch(page, `/api/promotions/${id}`, { method: "PATCH", json: { expectedUpdatedAt: current.updatedAt, active } });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
}

const overlap = (a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** The single visible element of `l`, once it is on screen. */
async function onlyVisible(l: Locator): Promise<Locator> {
  const visible = l.filter({ visible: true });
  await expect(visible).toHaveCount(1);
  await expect(visible).toBeVisible();
  return visible;
}

async function box(l: Locator) {
  const b = await l.boundingBox();
  expect(b).not.toBeNull();
  return b!;
}

test("home page order: video hero, builder, promotions, menu teaser; the contact is in the footer", async ({ page }) => {
  await page.goto("/");
  const ids = await page.locator("main > section, main section[id], main section[aria-labelledby]").evaluateAll((els) =>
    [...new Set(els.map((el) => el.id || el.getAttribute("aria-labelledby")))],
  );
  expect(ids.filter((id) => ["site-title", "arma-tu-helado", "promociones", "teaser-title"].includes(id!))).toEqual(["site-title", "arma-tu-helado", "promociones", "teaser-title"]);
  await expect(page.locator("main #contacto")).toHaveCount(0);
  await expect(page.getByRole("contentinfo").locator("#contacto")).toHaveCount(1);
  // The hero: the video under a brown veil, the name, the slogan and the two ways forward, all centred.
  const hero = page.getByTestId("home-hero");
  await expect(hero.getByTestId("presentation-video").locator("video")).toBeAttached();
  await expect(hero.getByRole("heading", { level: 1 })).toHaveText(/La\s*Rosinelda/);
  await expect(hero).toContainText("Cada copa, una fiestita.");
  await expect(hero.getByRole("link", { name: /^Arma tu helado/ })).toHaveAttribute("href", "/#arma-tu-helado");
  await expect(hero.getByRole("link", { name: /^Ver la carta/ })).toHaveAttribute("href", "/carta");
  const heroBox = await box(hero);
  const pill = await box(hero.getByTestId("pill-name"));
  const slogan = await box(hero.getByText("Cada copa,"));
  // «Rosinelda» on its own line on a phone is centred; on desktop the whole «La Rosinelda» line is.
  const line = await box(hero.getByRole("heading", { level: 1 }).locator(":scope > span"));
  for (const [label, b] of [["name line", line], ["slogan", slogan]] as const) {
    expect(Math.abs(b.x + b.width / 2 - (heroBox.x + heroBox.width / 2)), label).toBeLessThanOrEqual(4);
  }
  expect(pill.width).toBeGreaterThan(0);
  // The demo notice spans the footer's full width, centred, below the two columns.
  const notice = page.getByTestId("demo-notice");
  await expect(notice).toHaveCSS("text-align", "center");
  expect((await box(notice)).y).toBeGreaterThan((await box(page.getByRole("contentinfo").locator("#contacto"))).y);
});

test("the header's capsule is centred on the page and its only call is the big red «Arma tu helado» with a yellow shadow", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "mobile", "the capsule shows from lg up; phones keep the drawer (D-032)");
  for (const width of [1440, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/carta");
    const capsule = await box(page.getByTestId("header-capsule"));
    const viewport = page.viewportSize()!;
    expect(Math.abs(capsule.x + capsule.width / 2 - viewport.width / 2), `capsule centre at ${width}`).toBeLessThanOrEqual(2);
    const cta = page.getByTestId("header-builder");
    await expect(cta).toHaveAttribute("href", "/#arma-tu-helado");
    await expect(cta).toHaveCSS("box-shadow", /rgb\(251, 211, 86\)/); // --brand-yellow
    await expect(cta).toHaveCSS("background-color", "rgb(187, 31, 52)"); // --brand-red
    await expect(page.getByRole("banner").getByRole("link", { name: /WhatsApp/ })).toHaveCount(0);
  }
});

test("the header's «Arma tu helado» stays on one line and clear of the capsule from lg to xl", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "mobile", "the capsule shows from lg up (D-032)");
  for (const width of [1024, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    const cta = page.getByTestId("header-builder");
    // One line box for the label: a wrapped «Arma tu / helado» gives two client rects.
    const lines = await cta.evaluate((el) => {
      const text = [...el.childNodes].find((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim())!;
      const range = document.createRange();
      range.selectNodeContents(text);
      return range.getClientRects().length;
    });
    expect(lines, `CTA lines at ${width}`).toBe(1);
    expect(overlap(await box(cta), await box(page.getByTestId("header-capsule"))), `CTA over capsule at ${width}`).toBe(false);
    const capsule = await box(page.getByTestId("header-capsule"));
    expect(Math.abs(capsule.x + capsule.width / 2 - width / 2), `capsule centre at ${width}`).toBeLessThanOrEqual(2);
  }
});

test("WhatsApp floats bottom right with the official glyph in brand colours, named, clear of the video's pause and the builder's total", async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const float = page.getByTestId("whatsapp-float");
  await expect(float).toHaveAccessibleName("WhatsApp (se abre en otra pestaña)");
  await expect(float).toHaveCSS("position", "fixed");
  await expect(float.locator("svg path")).toHaveCount(1);
  await expect(float).toHaveCSS("background-color", "rgb(97, 52, 14)"); // --brand-brown, never WhatsApp green
  await expect(float).toHaveCSS("color", "rgb(255, 255, 255)");
  const viewport = page.viewportSize()!;
  const floatBox = await box(float);
  expect(floatBox.x + floatBox.width).toBeGreaterThan(viewport.width - 40);
  expect(floatBox.y + floatBox.height).toBeGreaterThan(viewport.height - 40);

  // The video's pause button: scroll so it is on screen, then compare with the float.
  const toggle = page.getByTestId("video-toggle");
  await toggle.scrollIntoViewIfNeeded();
  expect(overlap(await box(toggle), await box(float)), `pause covered on ${testInfo.project.name}`).toBe(false);
  await toggle.click(); // and it can be pressed

  // The builder's total, at every scroll position through the builder.
  await page.locator("#arma-tu-helado").scrollIntoViewIfNeeded();
  const total = page.getByTestId("builder-total");
  for (let i = 0; i < 4; i++) {
    expect(overlap(await box(total), await box(float)), `total covered on ${testInfo.project.name}, step ${i}`).toBe(false);
    await page.mouse.wheel(0, 400);
  }
});

test("promotion cards show a picture from our own origin; with none live, the featured product stands there with its price", async ({ page }) => {
  await page.goto("/");
  const cards = page.locator("#promociones").getByTestId("site-promotion");
  const count = await cards.count();
  expect(count).toBeGreaterThan(0);
  const origin = new URL(page.url()).origin;
  for (let i = 0; i < count; i++) {
    const src = await cards.nth(i).locator("img").evaluate((img) => (img as HTMLImageElement).src);
    expect(new URL(src).origin).toBe(origin);
    expect(src).not.toContain("/illustrations/");
  }
  // The demo «Martes de copas» names the Copa Rosinelda: its photo, not another product's.
  const martes = page.locator('[data-testid="site-promotion"][data-promotion="Martes de copas 2 × 1"] img');
  await expect(martes).toHaveAttribute("src", /copa-rosinelda/);

  await login(page);
  const { body } = await browserFetch(page, "/api/promotions", { method: "GET" });
  const live = (body.promotions as Promotion[]).filter((p) => p.active);
  try {
    for (const p of live) await setActive(page, p.id, false);
    await page.goto("/");
    const featured = page.locator("#promociones").getByTestId("featured-product");
    await expect(featured).toHaveAttribute("data-product", "Copa Frisky");
    await expect(featured.getByTestId("featured-price")).toHaveText(/^\$\d+\.\d{2}$/);
    await expect(page.locator('[data-testid="home-product"][data-product="Copa Frisky"]')).toHaveCount(0); // not twice
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(violations.map((v) => v.id)).toEqual([]);
  } finally {
    for (const p of live) await setActive(page, p.id, true);
  }
  await page.goto("/");
  await expect(page.locator("#promociones").getByTestId("site-promotion")).toHaveCount(count);
});

test("«Tarde de cielo» (delivery C): the public pages have the diagonal background, cards stay white, the panel and the till do not", async ({ page }) => {
  for (const path of ["/", "/carta"]) {
    await page.goto(path);
    const bg = await page.getByTestId("public-page").evaluate((el) => getComputedStyle(el).backgroundImage);
    expect(bg, path).toMatch(/^linear-gradient\(160deg/);
    // Diluted: the sky and yellow stops are light mixes, never the full tokens.
    expect(bg, path).not.toContain("rgb(125, 203, 227)");
    expect(bg, path).not.toContain("rgb(251, 211, 86)");
  }
  await page.goto("/");
  await expect(page.getByTestId("builder-step")).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(page.getByTestId("home-product").first()).toHaveCSS("background-color", "rgb(255, 255, 255)");

  await login(page);
  for (const path of ["/admin", "/pos"]) {
    await page.goto(path);
    const gradients = await page.evaluate(() => [...document.querySelectorAll("body *")].filter((el) => getComputedStyle(el).backgroundImage.startsWith("linear-gradient(160deg")).length);
    expect(gradients, path).toBe(0);
  }
});

/** A computed colour as [r, g, b, alpha] with 0–255 channels; Chrome gives color-mix results as color(srgb …). */
function channels(css: string): [number, number, number, number] {
  const rgb = /^rgba?\((\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?)(?:,\s*([\d.]+))?\)$/.exec(css);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), rgb[4] === undefined ? 1 : Number(rgb[4])];
  const srgb = /^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)$/.exec(css);
  if (srgb) return [Number(srgb[1]) * 255, Number(srgb[2]) * 255, Number(srgb[3]) * 255, srgb[4] === undefined ? 1 : Number(srgb[4])];
  throw new Error(`Unexpected colour: ${css}`);
}

async function expectColour(l: Locator, property: string, expected: [number, number, number, number], label: string) {
  const actual = channels(await l.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), property));
  for (let i = 0; i < 3; i++) expect(Math.abs(actual[i] - expected[i]), `${label}: ${actual}`).toBeLessThanOrEqual(1);
  expect(Math.abs(actual[3] - expected[3]), `${label} alpha: ${actual}`).toBeLessThanOrEqual(0.01);
}

test("section colours of proposal B (D-041): white header, brown veil, builder on the sky, yellow and sky bands, brown footer", async ({ page }) => {
  const brown: [number, number, number, number] = [97, 52, 14, 1];
  const white: [number, number, number, number] = [255, 255, 255, 1];
  for (const path of ["/", "/carta"]) {
    await page.goto(path);
    // Header: white across the whole width with a 3 px brown rule below; the yellow band above it unchanged.
    // Only the visible one: while the page streams, or after the router hides the page it left, a second
    // copy can sit in the DOM and boundingBox() of a hidden one is null (D-042).
    const header = await onlyVisible(page.getByRole("banner"));
    await expectColour(header, "background-color", white, `${path} header`);
    await expect(header).toHaveCSS("border-bottom-width", "3px");
    await expectColour(header, "border-bottom-color", brown, `${path} header rule`);
    expect((await box(header)).width).toBe(page.viewportSize()!.width);
    // The band streams in after its empty fallback; both are yellow, and the real one comes last.
    await expect(page.getByTestId("site-band").last()).toHaveCSS("background-color", "rgb(251, 211, 86)");
    // Footer: brown with white text and yellow eyebrows.
    const footer = await onlyVisible(page.getByRole("contentinfo"));
    await expectColour(footer, "background-color", brown, `${path} footer`);
    await expectColour(footer, "color", white, `${path} footer text`);
    await expectColour(footer.getByText("Visítanos", { exact: true }), "color", [251, 211, 86, 1], `${path} footer eyebrow`);
  }

  await page.goto("/");
  // The hero's veil: brown at 75 % over the video.
  await expectColour(page.getByTestId("home-hero").getByTestId("hero-veil"), "background-color", [97, 52, 14, 0.75], "hero veil");
  // The builder has no band of its own: the sky shows through; its stage and step stay white.
  await expect(page.locator("#arma-tu-helado")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(page.getByTestId("builder-step")).toHaveCSS("background-color", "rgb(255, 255, 255)");
  // Promotions: diluted yellow (45 %), white cards, every shadow brown.
  const promotions = page.locator("#promociones");
  await expectColour(promotions, "background-color", [253, 235, 179, 1], "promotions band");
  await expect(promotions).toHaveCSS("border-bottom-width", "3px");
  const promoCards = promotions.getByTestId("site-promotion");
  expect(await promoCards.count()).toBeGreaterThan(1);
  for (const card of await promoCards.all()) {
    await expect(card).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expect(card).toHaveCSS("box-shadow", /(^|, )rgb\(97, 52, 14\) \d+px \d+px 0px 0px$/); // Tailwind's empty ring layers come first
  }
  // «La carta en cuatro bocados»: diluted sky (35 %), white cards, every shadow red.
  const teaser = await onlyVisible(page.getByTestId("menu-teaser"));
  await expectColour(teaser, "background-color", [210, 237, 245, 1], "teaser band");
  for (const card of await teaser.getByTestId("home-product").all()) {
    await expect(card).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expect(card).toHaveCSS("box-shadow", /(^|, )rgb\(187, 31, 52\) \d+px \d+px 0px 0px$/);
  }
  // The teaser band reaches the footer: no strip of the page background between them. Polled so the
  // measure waits for the layout to settle (cards and fonts still arriving), with the same 1 px bound.
  const footer = await onlyVisible(page.getByRole("contentinfo"));
  await expect
    .poll(async () => {
      const [t, f] = [await box(teaser), await box(footer)];
      return Math.abs(t.y + t.height - f.y);
    })
    .toBeLessThanOrEqual(1);
});
