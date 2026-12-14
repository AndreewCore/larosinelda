/**
 * README mockups (D-044), outside CI: `pnpm build && pnpm screenshots`.
 *
 * Copies the local demo database (data/f114.db, whose photos live in
 * public/uploads: the Blob answers 403 to headless Chrome) to
 * data/mockups.db, applies the migrations, starts `next start` on it, takes
 * the raw screens, then renders each one inside a device frame drawn here in
 * HTML/CSS (generic greys, no logos or trademarked shapes) and writes WebP to
 * docs/screenshots/. Never touches Turso: the URL is always a local file.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { createClient } from "@libsql/client";
import { chromium, type Browser, type Page } from "@playwright/test";
import { migrate } from "drizzle-orm/libsql/migrator";
import sharp from "sharp";
import { fileSeedAssets, runSeed } from "@/db/seed";
import { ScryptPasswordHasher } from "@/modules/auth/infrastructure/scrypt-password-hasher";
import { createDatabase } from "@/shared/db/client";
import { LocalDevStorage } from "@/shared/images/adapters";

const SOURCE_DB = process.env.MOCKUP_SOURCE_DB ?? "data/f114.db";
const MOCKUP_DB = "data/mockups.db";
const PORT = Number(process.env.MOCKUP_PORT ?? 3210);
const BASE = `http://localhost:${PORT}`;
const OUT = "docs/screenshots";
// Set on the copy only, so the script never needs the demo database's real passwords.
const ADMIN = { email: "admin@rosinelda.test", password: "mockup-admin-pass" };
const CASHIER = { email: "cajero@rosinelda.test", password: "mockup-cashier-pass" };

type Device = "laptop" | "tablet" | "tabletLandscape" | "phone";

/** Viewport of each device: the screen size the page is rendered at. */
const VIEWPORT: Record<Device, { width: number; height: number; mobile: boolean }> = {
  laptop: { width: 1440, height: 900, mobile: false },
  tablet: { width: 820, height: 1180, mobile: true },
  tabletLandscape: { width: 1180, height: 820, mobile: true },
  phone: { width: 390, height: 844, mobile: true },
};

/**
 * Fresh copy of the demo database with every migration and the current seed
 * applied, so the copy carries today's shop data (hours, retired products)
 * even when the source file predates them.
 */
async function prepareDatabase() {
  rmSync(MOCKUP_DB, { force: true });
  const source = createClient({ url: `file:${SOURCE_DB}` });
  await source.execute(`VACUUM INTO '${MOCKUP_DB}'`);
  source.close();
  const database = createDatabase({ url: `file:${MOCKUP_DB}` });
  const client = database.client;
  await migrate(database.db, { migrationsFolder: "drizzle" });
  const hasher = new ScryptPasswordHasher();
  // Local images only: the mockups never write to a real Blob store.
  await runSeed(database, { admin: ADMIN, cashier: CASHIER }, hasher, { images: new LocalDevStorage(), assets: fileSeedAssets("assets/images") });
  for (const who of [ADMIN, CASHIER]) {
    await client.execute({ sql: "UPDATE users SET password_hash = ?, must_change_password = 0, active = 1 WHERE email = ?", args: [await hasher.hash(who.password), who.email] });
  }
  await client.execute("DELETE FROM sessions");
  await client.execute("DELETE FROM login_attempts");
  client.close();
}

/** Starts the production build on the mockup database and waits until it answers. */
async function startServer(): Promise<ChildProcess> {
  if (await fetch(`${BASE}/login`).then(() => true, () => false)) throw new Error(`Port ${PORT} is already in use; set MOCKUP_PORT.`);
  const server = spawn("pnpm", ["-s", "start", "-p", String(PORT)], {
    env: { ...process.env, TURSO_DATABASE_URL: `file:${MOCKUP_DB}`, TURSO_AUTH_TOKEN: "", BLOB_READ_WRITE_TOKEN: "" },
    stdio: "ignore",
    // Own process group: killing pnpm alone would orphan next-server on the port.
    detached: true,
  });
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`${BASE}/login`)).ok) return server;
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  stopServer(server);
  throw new Error(`The server did not answer on ${BASE}.`);
}

/** Stops `pnpm start` and the next-server it spawned. */
function stopServer(server: ChildProcess) {
  if (server.pid) process.kill(-server.pid, "SIGTERM");
}

async function login(page: Page, who: { email: string; password: string }) {
  await page.goto(`${BASE}/login`);
  await page.getByLabel("Correo").fill(who.email);
  await page.getByLabel("Contraseña").fill(who.password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await page.waitForURL(/\/(admin|pos)/);
}

/** Waits for images and fonts, and stops animations so the shot is stable. */
async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  await page.addStyleTag({ content: "*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}" });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
}

/** Opens a page on a device, runs `prepare` and returns the viewport screenshot. */
async function shoot(browser: Browser, device: Device, path: string, options: { as?: typeof ADMIN; prepare?: (page: Page) => Promise<void> } = {}): Promise<Buffer> {
  const { width, height, mobile } = VIEWPORT[device];
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: mobile, hasTouch: mobile, reducedMotion: "reduce" });
  const page = await context.newPage();
  if (options.as) await login(page, options.as);
  await page.goto(`${BASE}${path}`);
  await settle(page);
  if (options.prepare) {
    await options.prepare(page);
    await settle(page);
  }
  const shot = await page.screenshot();
  await context.close();
  return shot;
}

/** Sells one product with a test card as the cashier and returns the invoice id, or null. */
async function makeInvoice(browser: Browser): Promise<number | null> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await login(page, CASHIER);
  const api = context.request;
  const menu = await (await api.get(`${BASE}/api/catalog/products`)).json().catch(() => null);
  const products: { id: number }[] = menu?.products ?? menu?.items ?? [];
  const post = (productId: number, expectedTotalCents: number) =>
    api.post(`${BASE}/api/sales/checkout`, {
      headers: { "idempotency-key": crypto.randomUUID() },
      data: { lines: [{ productId, quantity: 2 }], payment: { method: "TEST_CARD", testCardId: "DEMO_APPROVED" }, expectedTotalCents },
    });
  let found: number | null = null;
  for (const product of products.slice(0, 10)) {
    const probe = await post(product.id, 0);
    const quoted = await probe.json().catch(() => null);
    const sold = probe.ok() ? quoted : await (async () => {
      const total = quoted?.error?.quote?.totalCents;
      if (typeof total !== "number") return console.log("checkout probe:", probe.status(), JSON.stringify(quoted).slice(0, 300)), null;
      const sale = await post(product.id, total);
      return sale.ok() ? sale.json() : (console.log("checkout:", sale.status(), (await sale.text()).slice(0, 300)), null);
    })();
    found = sold?.invoice?.id ?? sold?.invoiceId ?? null;
    if (found !== null) break;
  }
  await context.close();
  return found;
}

const FRAME_CSS = `
  *{box-sizing:border-box;margin:0}
  body{background:transparent;font-family:system-ui,sans-serif}
  img{display:block;width:100%;height:100%;object-fit:cover;object-position:top}
  .laptop{width:1200px}
  .laptop .lid{background:#1d1d1f;border-radius:22px 22px 0 0;padding:22px 22px 26px;position:relative}
  .laptop .lid::before{content:"";position:absolute;top:9px;left:50%;width:6px;height:6px;margin-left:-3px;border-radius:50%;background:#3a3a3c}
  .laptop .screen{aspect-ratio:1440/900;overflow:hidden;border-radius:4px;background:#000}
  .laptop .base{height:22px;margin:0 -70px;background:linear-gradient(#d4d4d8,#a1a1aa);border-radius:0 0 18px 18px;position:relative}
  .laptop .base::before{content:"";position:absolute;top:0;left:50%;width:180px;height:8px;margin-left:-90px;background:#8e8e93;border-radius:0 0 10px 10px}
  .tablet{background:#2c2c2e;border-radius:44px;padding:28px;box-shadow:inset 0 0 0 3px #48484a}
  .tablet .screen{overflow:hidden;border-radius:18px;background:#000}
  .portrait{width:600px}.portrait .screen{aspect-ratio:820/1180}
  .landscape{width:900px}.landscape .screen{aspect-ratio:1180/820}
  .phone{width:300px;background:#2c2c2e;border-radius:48px;padding:12px;box-shadow:inset 0 0 0 3px #48484a}
  .phone .screen{aspect-ratio:390/844;overflow:hidden;border-radius:38px;background:#000}
  .stage{display:inline-flex;align-items:flex-end;gap:0;padding:40px}
  .cover{position:relative;width:1600px;height:900px;padding:0}
  .cover .laptop{position:absolute;left:180px;top:70px}
  .cover .portrait{position:absolute;left:40px;top:330px;width:380px;padding:18px;border-radius:30px}
  .cover .phone{position:absolute;left:1260px;top:300px;width:260px}
`;

const src = (png: Buffer) => `data:image/png;base64,${png.toString("base64")}`;
const frames = {
  laptop: (png: Buffer) => `<div class="laptop"><div class="lid"><div class="screen"><img src="${src(png)}" alt=""></div></div><div class="base"></div></div>`,
  tablet: (png: Buffer) => `<div class="tablet portrait"><div class="screen"><img src="${src(png)}" alt=""></div></div>`,
  tabletLandscape: (png: Buffer) => `<div class="tablet landscape"><div class="screen"><img src="${src(png)}" alt=""></div></div>`,
  phone: (png: Buffer) => `<div class="phone"><div class="screen"><img src="${src(png)}" alt=""></div></div>`,
};

/** Renders framed HTML with a transparent background and writes it as WebP. */
async function renderFrame(browser: Browser, name: string, html: string) {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  await page.setContent(`<!doctype html><style>${FRAME_CSS}</style>${html}`);
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
  const png = await page.locator("body > *").first().screenshot({ omitBackground: true });
  await page.close();
  await sharp(png).webp({ quality: 86 }).toFile(`${OUT}/${name}.webp`);
  console.log(`${OUT}/${name}.webp`);
}

/** Takes every screen, frames it and writes the README images. */
async function main() {
  mkdirSync(OUT, { recursive: true });
  await prepareDatabase();
  const server = await startServer();
  const browser = await chromium.launch();
  try {
    // First, so the panel shows a day with a sale.
    const invoiceId = await makeInvoice(browser);
    const home = await shoot(browser, "laptop", "/");
    const homeTablet = await shoot(browser, "tablet", "/");
    const builder = await shoot(browser, "phone", "/#arma-tu-helado", {
      prepare: async (page) => {
        await page.locator("#arma-tu-helado").scrollIntoViewIfNeeded();
        await page.evaluate(() => document.getElementById("arma-tu-helado")?.scrollIntoView());
      },
    });
    const carta = await shoot(browser, "tablet", "/carta");
    const pos = await shoot(browser, "tabletLandscape", "/pos", { as: CASHIER });
    const panel = await shoot(browser, "laptop", "/admin", { as: ADMIN });

    await renderFrame(
      browser,
      "portada",
      `<div class="stage cover">${frames.laptop(home)}${frames.tablet(homeTablet)}${frames.phone(builder)}</div>`,
    );
    await renderFrame(browser, "inicio", `<div class="stage">${frames.laptop(home)}</div>`);
    await renderFrame(browser, "constructor", `<div class="stage">${frames.phone(builder)}</div>`);
    await renderFrame(browser, "carta", `<div class="stage">${frames.tablet(carta)}</div>`);
    await renderFrame(browser, "caja", `<div class="stage">${frames.tabletLandscape(pos)}</div>`);
    await renderFrame(browser, "panel", `<div class="stage">${frames.laptop(panel)}</div>`);

    if (invoiceId !== null) {
      const ticket = await shoot(browser, "phone", `/pos/facturas/${invoiceId}`, {
        as: CASHIER,
        prepare: async (page) => {
          await page.getByTestId("ticket-turn").scrollIntoViewIfNeeded();
        },
      });
      await renderFrame(browser, "ticket", `<div class="stage">${frames.phone(ticket)}</div>`);
    } else {
      console.log("ticket: skipped (no sale could be made on the demo database)");
    }
  } finally {
    await browser.close();
    stopServer(server);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
