import { expect, test, type Page } from "@playwright/test";

// Phase 11.2 (D-040): the header's links land where they say and stay there,
// the pill titles centre their word, and «Arma tu helado» is compact.
// Desktop and Pixel 7.

const SETTLE_MS = 1500;
const LINKS = ["Inicio", "Arma tu helado", "Promociones", "Contacto"] as const;
const TARGET: Record<(typeof LINKS)[number], string | null> = {
  Inicio: null,
  "Arma tu helado": "arma-tu-helado",
  Promociones: "promociones",
  Contacto: "contacto",
};

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 0) < 1024;

/** Follows a header link: the capsule or the red call on desktop, the side drawer on a phone. */
async function followHeaderLink(page: Page, name: (typeof LINKS)[number] | "Carta") {
  // The router keeps a page it left in the DOM, hidden (<Activity>): only the visible header counts.
  const visible = (testId: string) => page.getByTestId(testId).filter({ visible: true });
  if (isMobile(page)) {
    await visible("nav-drawer-trigger").click();
    await visible("nav-drawer").getByRole("link", { name, exact: true }).click();
  } else if (name === "Arma tu helado") {
    await visible("header-builder").click();
  } else {
    await visible("header-capsule").getByRole("link", { name, exact: true }).click();
  }
}

/** Where the page is: scrollY, the bottom limit, and the target's top relative to its scroll margin. */
function position(page: Page, id: string | null) {
  return page.evaluate((id) => {
    const el = id ? document.getElementById(id) : null;
    const rect = el?.getBoundingClientRect();
    const margin = el ? parseFloat(getComputedStyle(el).scrollMarginTop) || 0 : 0;
    return {
      y: Math.round(window.scrollY),
      max: document.documentElement.scrollHeight - window.innerHeight,
      offset: rect ? rect.top - margin : null,
      bottom: rect ? rect.bottom : null,
      viewport: window.innerHeight,
    };
  }, id);
}

/**
 * The page has landed: «Inicio» at the very top; a section's top at its
 * scroll margin (±8 px), or, for the footer's contact that cannot rise that
 * far, the page at its bottom with the section whole on screen. Checked
 * after SETTLE_MS and again later, so a late layout shift would show.
 */
async function expectLanded(page: Page, id: string | null, label: string) {
  await page.waitForTimeout(SETTLE_MS);
  const first = await position(page, id);
  if (id === null) {
    expect(first.y, `${label}: scrollY`).toBe(0);
  } else {
    expect(first.offset, `${label}: target exists`).not.toBeNull();
    if (first.y >= first.max - 1 && first.offset! > 8) {
      expect(first.bottom!, `${label}: at the bottom, section whole`).toBeLessThanOrEqual(first.viewport + 1);
    } else {
      expect(Math.abs(first.offset!), `${label}: section top under the header`).toBeLessThanOrEqual(8);
    }
  }
  await page.waitForTimeout(1000);
  const later = await position(page, id);
  expect(Math.abs(later.y - first.y), `${label}: the page did not move afterwards`).toBeLessThanOrEqual(1);
}

for (const from of ["/", "/carta"]) {
  test(`every header link from ${from} lands on its section and stays there`, async ({ page }) => {
    test.setTimeout(90_000);
    for (const name of LINKS) {
      await page.goto(from);
      await page.waitForLoadState("networkidle");
      // Start a little down the page, so «Inicio» has somewhere to come back from.
      await page.evaluate(() => window.scrollTo(0, 300));
      await followHeaderLink(page, name);
      const id = TARGET[name];
      await expect(page).toHaveURL(id ? new RegExp(`/#${id}$`) : /\/$/);
      await expectLanded(page, id, `${from} → ${name}`);
    }
  });
}

test("a direct visit to /#promociones, /#arma-tu-helado or /#contacto lands on the section", async ({ page }) => {
  for (const id of ["promociones", "arma-tu-helado", "contacto"]) {
    await page.goto("/carta"); // a different document first, so each visit is a real load
    await page.goto(`/#${id}`);
    await expectLanded(page, id, `direct /#${id}`);
  }
});

test("«Inicio» after using the builder and visiting the menu stays at the top (the builder no longer re-takes the focus)", async ({ page }) => {
  await page.goto("/#arma-tu-helado");
  await page.getByTestId("builder-step").getByRole("button", { name: /^Siguiente/ }).click();
  await expect(page.locator("#builder-step-title")).toBeFocused();
  // Client navigation both ways: the router keeps the home page (and the builder's state) hidden meanwhile.
  await followHeaderLink(page, "Carta");
  await expect(page).toHaveURL(/\/carta$/);
  await followHeaderLink(page, "Inicio");
  await expect(page).toHaveURL(/\/$/);
  await expectLanded(page, null, "/carta → Inicio after the builder");
  await expect(page.locator("#builder-step-title")).not.toBeFocused();
});

test("the hero reserves its height: the video loading does not push the page", async ({ page }) => {
  await page.goto("/");
  const hero = page.getByTestId("home-hero");
  const minHeight = await hero.evaluate((el) => parseFloat(getComputedStyle(el).minHeight));
  expect(minHeight).toBeGreaterThan(200);
  const before = (await hero.boundingBox())!.height;
  await page.waitForFunction(() => ((document.querySelector("[data-testid=home-hero] video") as HTMLVideoElement | null)?.readyState ?? 0) >= 1, null, { timeout: 10_000 }).catch(() => undefined);
  await page.waitForTimeout(SETTLE_MS);
  expect((await hero.boundingBox())!.height).toBe(before);
});

/** The pill's word, measured by its ink: the gaps to the pill's inner edge on each side. */
function inkGaps(page: Page, testId: string) {
  return page.getByTestId(testId).evaluate((pill) => {
    const text = pill.querySelector("[data-pill-text]") as HTMLElement;
    const style = getComputedStyle(pill);
    const context = document.createElement("canvas").getContext("2d")!;
    context.font = style.font;
    context.letterSpacing = style.letterSpacing === "normal" ? "0px" : style.letterSpacing;
    const ink = context.measureText(text.textContent!);
    const probe = document.createElement("span");
    probe.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline";
    text.append(probe);
    const baseline = probe.getBoundingClientRect().bottom;
    probe.remove();
    const box = pill.getBoundingClientRect();
    const border = parseFloat(style.borderTopWidth);
    const start = text.getBoundingClientRect().left;
    return {
      top: baseline - ink.actualBoundingBoxAscent - (box.top + border),
      bottom: box.bottom - border - (baseline + ink.actualBoundingBoxDescent),
      left: start - ink.actualBoundingBoxLeft - (box.left + border),
      right: box.right - border - (start + ink.actualBoundingBoxRight),
    };
  });
}

test("the word on every pill title is centred, vertically and horizontally (±2 px)", async ({ page }, testInfo) => {
  const widths = testInfo.project.name === "mobile" ? [null] : [1440, 1024];
  for (const width of widths) {
    if (width) await page.setViewportSize({ width, height: 900 });
    for (const [path, testId] of [["/", "pill-name"], ["/", "pill-builder"], ["/carta", "pill-carta"]] as const) {
      await page.goto(path);
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(300);
      const gaps = await inkGaps(page, testId);
      const label = `${testId} at ${width ?? "Pixel 7"}`;
      expect(Math.abs(gaps.top - gaps.bottom), `${label}: vertical ${JSON.stringify(gaps)}`).toBeLessThanOrEqual(2);
      expect(Math.abs(gaps.left - gaps.right), `${label}: horizontal ${JSON.stringify(gaps)}`).toBeLessThanOrEqual(2);
    }
  }
});

test("scoop cards carry no price and no «Incluida»", async ({ page }) => {
  await page.goto("/#arma-tu-helado");
  await page.getByTestId("builder-step").getByRole("button", { name: /^Siguiente/ }).click();
  const step = page.getByTestId("builder-step");
  await expect(step).toHaveAttribute("data-step", "flavours");
  await expect(step).not.toContainText("Incluida");
  await expect(step.getByTestId("builder-option").first().locator("[class*=tabular-nums]")).toHaveCount(0);
  await expect(step).toContainText(/incluidas? en el precio de la base/);
});

test("«Arma tu helado» is compact: at 1440×900 the stage, the steps and the total fit; on a phone the stage sits close to the options", async ({ page }, testInfo) => {
  if (testInfo.project.name !== "mobile") await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#arma-tu-helado");
  await page.waitForTimeout(SETTLE_MS);
  const viewport = page.viewportSize()!;
  const picture = (await page.getByTestId("builder-picture").boundingBox())!;
  const steps = (await page.getByRole("navigation", { name: "Pasos" }).boundingBox())!;
  const total = (await page.getByTestId("builder-total").boundingBox())!;
  if (testInfo.project.name === "mobile") {
    expect(steps.y - (picture.y + picture.height), "stage to steps").toBeLessThanOrEqual(16);
    expect(picture.height, "stage under a third of the screen").toBeLessThanOrEqual(viewport.height / 3);
  } else {
    for (const [label, b] of [["stage", picture], ["steps", steps], ["total", total]] as const) {
      expect(b.y, `${label} top`).toBeGreaterThanOrEqual(0);
      expect(b.y + b.height, `${label} bottom`).toBeLessThanOrEqual(viewport.height);
    }
    const nextButton = (await page.getByTestId("builder-step").getByRole("button", { name: /^Siguiente/ }).boundingBox())!;
    expect(nextButton.y + nextButton.height, "the first step's «Siguiente»").toBeLessThanOrEqual(viewport.height);
  }
});
