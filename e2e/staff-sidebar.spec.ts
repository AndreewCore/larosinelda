import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { drawerTrigger, goToSection, staffNavSettled } from "./support/nav";
import { E2E_USERS } from "./support/users";

// Phase 11.4 (D-042): the staff frame is a left sidebar from 1024 px (unfolded
// on desktops, folded to icons on landscape tablets) and a ☰ drawer below.
// Widths 1440, 1280, 1024 and 768 run in the desktop project; Pixel 7 in the
// mobile one.

type Role = "admin" | "cashier";

/** Sections as each role sees them, with where each link lands. */
const PANEL_SECTIONS = [
  ["Panel", /\/admin$/],
  ["Catálogo", /\/admin\/catalogo$/],
  ["Inventario", /\/admin\/inventario$/],
  ["Facturas", /\/admin\/facturas$/],
  ["Sitio", /\/admin\/sitio$/],
  ["Promociones", /\/admin\/promociones$/],
  ["Usuarios", /\/admin\/usuarios$/],
  ["Ajustes", /\/admin\/ajustes$/],
  ["Caja", /\/pos$/],
  ["Cocina", /\/pos\/cocina$/],
] as const;
const TILL_SECTIONS: Record<Role, ReadonlyArray<readonly [string, RegExp]>> = {
  admin: [
    ["Caja", /\/pos$/],
    ["Facturas", /\/pos\/facturas$/],
    ["Cocina", /\/pos\/cocina$/],
    ["Panel", /\/admin$/],
  ],
  cashier: [
    ["Caja", /\/pos$/],
    ["Facturas", /\/pos\/facturas$/],
    ["Cocina", /\/pos\/cocina$/],
  ],
};

const EXPANDED_MIN = 200; // the unfolded bar is 256 px
const COLLAPSED_MAX = 80; // folded to icons it is 72 px

/** Logs in through the form and waits for the role's landing page. */
async function login(page: Page, role: Role) {
  const user = E2E_USERS[role];
  await page.goto("/login");
  await page.getByLabel("Correo").fill(user.email);
  await page.getByLabel("Contraseña").fill(user.password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(role === "admin" ? /\/admin$/ : /\/pos$/);
}

/** How far the page scrolls sideways (0 when it does not). */
const overflowX = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const sidebar = (page: Page) => page.getByTestId("staff-sidebar");
const sidebarWidth = (page: Page) => sidebar(page).evaluate((el) => el.getBoundingClientRect().width);
const toggle = (page: Page) => page.getByTestId("staff-sidebar-toggle");

/** Runs axe (WCAG 2.0/2.1 A and AA) on the current page and expects no violations. */
async function expectNoAxeViolations(page: Page, label: string) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const summary = violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`);
  expect(summary, label).toEqual([]);
}

/**
 * Follows every section link of the current area through the UI (sidebar or
 * drawer), checking where it lands and that no page scrolls sideways.
 */
async function visitSections(page: Page, sections: ReadonlyArray<readonly [string, RegExp]>, start: string) {
  for (const [name, url] of sections) {
    await page.goto(start);
    await staffNavSettled(page);
    await goToSection(page, name);
    await expect(page, name).toHaveURL(url);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    expect(await overflowX(page), `${name}: sideways scroll`).toBeLessThanOrEqual(0);
  }
}

/** The section names the user can reach: in the sidebar, or in the drawer (closed again afterwards). */
async function sectionLabels(page: Page): Promise<string[]> {
  await staffNavSettled(page);
  const trigger = drawerTrigger(page);
  if (await trigger.isVisible()) {
    await trigger.click();
    await expect(page.getByTestId("nav-drawer").getByRole("link").first()).toBeVisible();
    const labels = await page.getByTestId("nav-drawer").getByRole("link").allInnerTexts();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("nav-drawer")).toBeHidden();
    return labels.map((l) => l.trim());
  }
  const links = page.getByTestId("staff-sidebar-nav").getByRole("link");
  // The panel's fallback has no links until the session is read (D-042): wait for the streamed ones.
  await expect(links.first()).toBeVisible();
  for (const link of await links.all()) await expect(link).toBeVisible();
  return (await links.allInnerTexts()).map((l) => l.trim());
}

for (const width of [1440, 1280, 1024, 768]) {
  test.describe(`${width} px`, () => {
    test.use({ viewport: { width, height: 900 } });
    test.beforeEach(({ isMobile }) => test.skip(isMobile, "fixed widths run in the desktop project"));

    test("the administrator reaches the 8 panel sections and the 3 till ones without sideways scroll", async ({ page }) => {
      await login(page, "admin");
      expect(await sectionLabels(page)).toEqual(PANEL_SECTIONS.map(([n]) => n));
      await visitSections(page, PANEL_SECTIONS, "/admin");
      await page.goto("/pos");
      expect(await sectionLabels(page)).toEqual(TILL_SECTIONS.admin.map(([n]) => n));
      await visitSections(page, TILL_SECTIONS.admin, "/pos");
    });

    test("the cashier reaches the 2 till sections without sideways scroll", async ({ page }) => {
      await login(page, "cashier");
      expect(await sectionLabels(page)).toEqual(TILL_SECTIONS.cashier.map(([n]) => n));
      await visitSections(page, TILL_SECTIONS.cashier, "/pos");
    });

    test("the frame matches the width: sidebar unfolded, folded or replaced by the drawer", async ({ page }) => {
      await login(page, "cashier");
      await staffNavSettled(page);
      if (width >= 1280) {
        await expect(sidebar(page)).toBeVisible();
        expect(await sidebarWidth(page)).toBeGreaterThan(EXPANDED_MIN);
        await expect(toggle(page)).toHaveAttribute("aria-expanded", "true");
        await expect(drawerTrigger(page)).toHaveCount(0);
      } else if (width >= 1024) {
        await expect(sidebar(page)).toBeVisible();
        expect(await sidebarWidth(page)).toBeLessThan(COLLAPSED_MAX);
        await expect(toggle(page)).toHaveAttribute("aria-expanded", "false");
      } else {
        await expect(sidebar(page)).toBeHidden();
        await expect(drawerTrigger(page)).toBeVisible();
      }
      // Whose shift it is stays on screen at every width.
      await expect(page.getByTestId("user-name").filter({ visible: true })).toHaveText(E2E_USERS.cashier.name);
      await expect(page.getByTestId("user-role").filter({ visible: true })).toHaveText("Cajero");
      // The current section is marked for assistive technology.
      if (width >= 1024) {
        await expect(page.getByTestId("staff-sidebar-nav").getByRole("link", { name: "Caja" })).toHaveAttribute("aria-current", "page");
      }
    });
  });
}

test.describe("desktop fold", () => {
  test.beforeEach(({ isMobile }) => test.skip(isMobile, "desktop only"));

  for (const width of [1440, 1280]) {
    test(`at ${width} px the sidebar folds to icons, unfolds, and the choice survives a reload without a flash`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      // The width the sidebar has when the HTML is parsed, before React hydrates.
      await page.addInitScript(() => {
        document.addEventListener("DOMContentLoaded", () => {
          const el = document.getElementById("staff-sidebar");
          (window as unknown as { firstWidth?: number }).firstWidth = el?.getBoundingClientRect().width;
        });
      });
      await login(page, "admin");
      await staffNavSettled(page);
      expect(await sidebarWidth(page)).toBeGreaterThan(EXPANDED_MIN);

      await toggle(page).click();
      await expect(toggle(page)).toHaveAttribute("aria-expanded", "false");
      await expect.poll(() => sidebarWidth(page)).toBeLessThan(COLLAPSED_MAX);
      // Folded, the names stay as accessible names and show as tooltips.
      const catalog = page.getByTestId("staff-sidebar-nav").getByRole("link", { name: "Catálogo" });
      await expect(catalog).toBeVisible();
      await catalog.hover();
      await expect(page.getByTestId("staff-sidebar-tooltip")).toHaveText("Catálogo");
      await expect(page.getByRole("button", { name: "Salir" }).filter({ visible: true })).toBeVisible();
      await expectNoAxeViolations(page, `folded sidebar at ${width}`);

      await page.reload();
      expect(await page.evaluate(() => (window as unknown as { firstWidth?: number }).firstWidth)).toBeLessThan(COLLAPSED_MAX);
      await expect(toggle(page)).toHaveAttribute("aria-expanded", "false");

      await toggle(page).click();
      await expect(toggle(page)).toHaveAttribute("aria-expanded", "true");
      await expect.poll(() => sidebarWidth(page)).toBeGreaterThan(EXPANDED_MIN);
      await page.reload();
      expect(await page.evaluate(() => (window as unknown as { firstWidth?: number }).firstWidth)).toBeGreaterThan(EXPANDED_MIN);
      await expectNoAxeViolations(page, `unfolded sidebar at ${width}`);
    });
  }

  test("a landscape tablet starts folded and unfolds on demand, leaving the till the room", async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await login(page, "admin");
    await page.goto("/pos");
    await staffNavSettled(page);
    expect(await sidebarWidth(page)).toBeLessThan(COLLAPSED_MAX);
    await expectNoAxeViolations(page, "/pos with the folded sidebar at 1024");
    await toggle(page).click();
    await expect.poll(() => sidebarWidth(page)).toBeGreaterThan(EXPANDED_MIN);
    expect(await overflowX(page)).toBeLessThanOrEqual(0);
    await expectNoAxeViolations(page, "/pos with the unfolded sidebar at 1024");
    // The tablet's unfolding holds for the visit only: on a new load it is folded again.
    await page.reload();
    await staffNavSettled(page);
    expect(await sidebarWidth(page)).toBeLessThan(COLLAPSED_MAX);
  });
});

test.describe("drawer", () => {
  for (const role of ["admin", "cashier"] as const) {
    test(`the ${role} opens the drawer, closes it without the page jumping, and navigates from it`, async ({ page, isMobile }) => {
      if (!isMobile) await page.setViewportSize({ width: 768, height: 1024 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await login(page, role);
      await page.goto("/pos");
      await staffNavSettled(page);
      await expect(sidebar(page)).toBeHidden();
      // The top bar keeps whose shift it is and «Salir» next to the ☰.
      await expect(page.getByTestId("user-name").filter({ visible: true })).toHaveText(E2E_USERS[role].name);
      await expect(page.getByRole("button", { name: "Salir" })).toBeVisible();

      // Down the product grid, then open and close with Esc: the page stays put and the focus returns to ☰.
      await page.evaluate(() => window.scrollTo(0, 600));
      const before = await page.evaluate(() => Math.round(window.scrollY));
      expect(before).toBeGreaterThan(0);
      await drawerTrigger(page).click();
      const drawer = page.getByTestId("nav-drawer");
      await expect(drawer).toBeVisible();
      await expectNoAxeViolations(page, `drawer open (${role})`);
      await page.keyboard.press("Escape");
      await expect(drawer).toBeHidden();
      await expect(drawerTrigger(page)).toBeFocused();
      expect(await page.evaluate(() => Math.round(window.scrollY))).toBe(before);

      // A click outside closes it too.
      await drawerTrigger(page).click();
      await expect(drawer).toBeVisible();
      await page.mouse.click((page.viewportSize()?.width ?? 400) - 10, 400);
      await expect(drawer).toBeHidden();
      await expect(drawerTrigger(page)).toBeFocused();

      // Following a link lands on the section with the focus back on ☰.
      await drawerTrigger(page).click();
      await drawer.getByRole("link", { name: "Facturas", exact: true }).click();
      await expect(page).toHaveURL(/\/pos\/facturas$/);
      await expect(drawer).toBeHidden();
      await expect(drawerTrigger(page)).toBeFocused();
      expect(await overflowX(page)).toBeLessThanOrEqual(0);
    });
  }

  test("on a phone every section of both areas is reachable from the drawer without sideways scroll", async ({ page, isMobile }) => {
    test.skip(!isMobile, "Pixel 7");
    await login(page, "admin");
    expect(await sectionLabels(page)).toEqual(PANEL_SECTIONS.map(([n]) => n));
    await visitSections(page, PANEL_SECTIONS, "/admin");
    await visitSections(page, TILL_SECTIONS.admin, "/pos");
  });

  test("on a phone the cashier reaches the 2 till sections without sideways scroll", async ({ page, isMobile }) => {
    test.skip(!isMobile, "Pixel 7");
    await login(page, "cashier");
    expect(await sectionLabels(page)).toEqual(TILL_SECTIONS.cashier.map(([n]) => n));
    await visitSections(page, TILL_SECTIONS.cashier, "/pos");
  });
});

// The panel's frame shows its sections only to whoever may enter it (D-036, D-042): a cashier
// who opens /admin by hand gets «Acceso denegado» and the till's links, never a link to /admin/*.
for (const width of [1440, 1280, 1024, 768]) {
  test(`at ${width} px a cashier on /admin sees no panel section and no panel name; the administrator sees the 9`, async ({ page, isMobile }) => {
    test.skip(isMobile, "fixed widths run in the desktop project");
    await page.setViewportSize({ width, height: 900 });
    await login(page, "cashier");
    await page.goto("/admin");
    await expect(page.getByRole("heading", { level: 1, name: "Acceso denegado" })).toBeVisible();
    expect(await sectionLabels(page)).toEqual(TILL_SECTIONS.cashier.map(([n]) => n));
    await expectNoPanelLinks(page);
    // D-043: the frame's name follows the role like its links.
    await expect(page.getByText("Administración", { exact: true })).toHaveCount(0);
    if (width >= 1024) await expect(page.getByTestId("staff-area").filter({ visible: true })).toHaveText("Caja");
  });
}

test("on a phone a cashier on /admin finds no panel section in the drawer", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Pixel 7");
  await login(page, "cashier");
  await page.goto("/admin");
  await expect(page.getByRole("heading", { level: 1, name: "Acceso denegado" })).toBeVisible();
  await staffNavSettled(page);
  await drawerTrigger(page).click();
  const drawer = page.getByTestId("nav-drawer");
  await expect(drawer).toBeVisible();
  expect((await drawer.getByRole("link").allInnerTexts()).map((l) => l.trim())).toEqual(TILL_SECTIONS.cashier.map(([n]) => n));
  await expect(drawer.locator('a[href^="/admin"]')).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expectNoPanelLinks(page);
  await expect(page.getByText("Administración", { exact: true })).toHaveCount(0);
});

test("the administrator still sees the 9 panel sections on /admin, on desktop and phone", async ({ page }) => {
  await login(page, "admin");
  await page.goto("/admin/inventario");
  expect(await sectionLabels(page)).toEqual(PANEL_SECTIONS.map(([n]) => n));
});

/** No link to the panel anywhere in the DOM: not in the sidebar, the top bar or a fallback. */
async function expectNoPanelLinks(page: Page) {
  await staffNavSettled(page);
  await expect(page.locator('a[href="/admin"], a[href^="/admin/"]')).toHaveCount(0);
}
