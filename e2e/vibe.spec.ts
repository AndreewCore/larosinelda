import { expect, test, type Locator, type Page } from "@playwright/test";
import { drawerTrigger, staffNavSettled } from "./support/nav";
import { E2E_USERS } from "./support/users";

// Phase 8 (R11, D-032): the Vibe Pack micro-interaction. On phones the site
// and the staff areas navigate with an animated side drawer that traps focus,
// closes with Esc, a tap outside or a followed link, and exposes
// aria-expanded/aria-controls; on desktop the links stay in the bar. The
// logo's swirl is served on load and sways on hover. With
// prefers-reduced-motion nothing animates. Neither shifts the layout.

/** Logs in through the form and waits for the role's landing page. */
async function login(page: Page, role: "admin" | "cashier") {
  const user = E2E_USERS[role];
  await page.goto("/login");
  await page.getByLabel("Correo").fill(user.email);
  await page.getByLabel("Contraseña").fill(user.password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(role === "admin" ? /\/admin$/ : /\/pos$/);
}

// Visible only: see drawerTrigger in support/nav.ts (the /pos header streams, D-036).
const trigger = drawerTrigger;
const drawer = (page: Page) => page.getByTestId("nav-drawer");

/** Whether the focused element is inside `container`. */
const focusInside = (container: Locator) => container.evaluate((el) => el.contains(document.activeElement));

/** Checks the keyboard contract of the drawer: open, trapped focus, Esc, focus back on the button. */
async function expectKeyboardDrawer(page: Page, links: string[]) {
  const button = trigger(page);
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await button.focus();
  await page.keyboard.press("Enter");
  const panel = drawer(page);
  await expect(panel).toBeVisible();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await expect(panel).toHaveAttribute("role", "dialog");
  await expect(panel).toHaveAccessibleName("Menú");
  expect(await button.getAttribute("aria-controls")).toBe(await panel.getAttribute("id"));
  for (const name of links) await expect(panel.getByRole("link", { name, exact: true })).toBeVisible();

  // Tab and Shift+Tab never leave the panel: more presses than it has stops.
  for (let i = 0; i < links.length + 3; i++) {
    await page.keyboard.press("Tab");
    expect(await focusInside(panel)).toBe(true);
  }
  for (let i = 0; i < links.length + 3; i++) {
    await page.keyboard.press("Shift+Tab");
    expect(await focusInside(panel)).toBe(true);
  }

  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await expect(button).toBeFocused();
}

test.describe("side drawer on phones", () => {
  test.beforeEach(({ isMobile }) => test.skip(!isMobile, "the drawer only exists below 640 px"));

  test("public site: opens and closes with the keyboard, traps focus, closes on a tap outside and on a link", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("navigation", { name: "Secciones" })).toBeHidden(); // the bar links are desktop only
    await expectKeyboardDrawer(page, ["Carta", "Contacto"]);

    await trigger(page).click();
    await expect(drawer(page)).toBeVisible();
    await page.mouse.click(20, 400); // on the overlay, left of the panel
    await expect(drawer(page)).toBeHidden();

    await trigger(page).click();
    await drawer(page).getByRole("link", { name: "Contacto", exact: true }).click();
    await expect(drawer(page)).toBeHidden();
    await expect(page).toHaveURL(/#contacto$/);
  });

  test("staff area: the drawer lists the sections, marks the current one and navigates", async ({ page }) => {
    await login(page, "admin");
    // The panel's links now stream with the session like the till's (D-042): wait for the real ☰.
    await staffNavSettled(page);
    await expectKeyboardDrawer(page, ["Panel", "Catálogo", "Inventario", "Facturas", "Sitio", "Promociones", "Usuarios", "Ajustes", "Caja", "Cocina"]);

    await trigger(page).click();
    await expect(drawer(page).getByRole("link", { name: "Panel", exact: true })).toHaveAttribute("aria-current", "page");
    // Escape is covered above; here the keyboard follows a link.
    await drawer(page).getByRole("link", { name: "Catálogo", exact: true }).press("Enter");
    await expect(page).toHaveURL(/\/admin\/catalogo$/);
    await expect(drawer(page)).toBeHidden();
    await trigger(page).click();
    await expect(drawer(page).getByRole("link", { name: "Catálogo", exact: true })).toHaveAttribute("aria-current", "page");
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: "Salir" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await login(page, "cashier");
    await staffNavSettled(page);
    await trigger(page).click();
    await expect(drawer(page).getByRole("link")).toHaveText(["Caja", "Facturas", "Cocina"]);
  });
});

test("desktop keeps the links in the bar and has no drawer button", async ({ page, isMobile }) => {
  test.skip(isMobile, "desktop layout");
  await page.goto("/");
  await expect(page.getByRole("navigation", { name: "Secciones" }).getByRole("link", { name: "Carta" })).toBeVisible();
  await expect(trigger(page)).toBeHidden();
  await login(page, "admin");
  await expect(page.getByRole("navigation", { name: "Secciones" }).getByRole("link", { name: "Catálogo" })).toBeVisible();
  await expect(trigger(page)).toBeHidden();
});

/** The animation running on the logo's swirl ("none" when nothing animates). */
const swirlAnimation = (page: Page) => page.getByTestId("logo-swirl").first().evaluate((el) => getComputedStyle(el).animationName);

test("the logo's swirl is served on load and sways on hover, without moving the layout", async ({ page }) => {
  await page.goto("/login");
  const logo = page.getByTestId("brand-logo").first();
  await expect(logo).toBeVisible();
  expect(await swirlAnimation(page)).toBe("rosinelda-serve");
  const before = await logo.boundingBox();
  const heading = await page.getByRole("heading", { level: 1 }).boundingBox();

  await logo.hover();
  expect(await swirlAnimation(page)).toBe("rosinelda-serve, rosinelda-sway");
  await page.waitForTimeout(300); // mid-sway
  expect(await logo.boundingBox()).toEqual(before);
  expect(await page.getByRole("heading", { level: 1 }).boundingBox()).toEqual(heading);
});

test("with prefers-reduced-motion the logo and the drawer do not animate", async ({ page, isMobile }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  expect(await swirlAnimation(page)).toBe("none");
  await page.getByTestId("brand-logo").first().hover();
  expect(await swirlAnimation(page)).toBe("none");

  if (isMobile) {
    await trigger(page).click();
    await expect(drawer(page)).toBeVisible();
    expect(await drawer(page).evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
    await page.keyboard.press("Escape");
    await expect(drawer(page)).toBeHidden(); // closes at once: no exit animation to wait for
  }

  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.reload();
  expect(await swirlAnimation(page)).toBe("rosinelda-serve");
});
