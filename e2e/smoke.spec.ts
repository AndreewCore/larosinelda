import { expect, test } from "@playwright/test";

// Bootstrap smoke: the production build serves the home page.
test("home page renders", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});
