import { expect, type Page } from "@playwright/test";

/**
 * The drawer button the user can see. On /pos the links depend on the session
 * (D-036), so for a moment after load React keeps the streamed header inside a
 * hidden <div> next to the fallback one: two buttons, one of them hidden.
 */
export const drawerTrigger = (page: Page) => page.getByTestId("nav-drawer-trigger").filter({ visible: true });

/** Waits until the streamed staff header has replaced its fallback (one drawer button left in the DOM). */
export async function staffNavSettled(page: Page) {
  await expect(page.getByTestId("nav-drawer-trigger")).toHaveCount(1);
}

/**
 * Follows a section link of the staff header. On phones the sections live in
 * the side drawer (Vibe Pack, D-032), so it is opened first; on desktop the
 * links are in the bar.
 */
export async function goToSection(page: Page, name: string) {
  await staffNavSettled(page);
  const trigger = drawerTrigger(page);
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
