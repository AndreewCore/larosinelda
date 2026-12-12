import { expect, type Page } from "@playwright/test";

/**
 * Follows a section link of the staff header. On phones the sections live in
 * the side drawer (Vibe Pack, D-032), so it is opened first; on desktop the
 * links are in the bar.
 */
export async function goToSection(page: Page, name: string) {
  const trigger = page.getByTestId("nav-drawer-trigger");
  if (await trigger.isVisible()) {
    await trigger.click();
    const drawer = page.getByTestId("nav-drawer");
    await expect(drawer).toBeVisible();
    await drawer.getByRole("link", { name, exact: true }).click();
    await expect(drawer).toBeHidden();
  } else {
    await page.getByRole("navigation", { name: "Secciones" }).getByRole("link", { name, exact: true }).click();
  }
}
