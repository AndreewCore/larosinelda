import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { and, eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { ImageManifest } from "@/db/image-manifest";
import { DB_NOW_MS } from "@/db/schema/_columns";
import { categories, invoiceSequence, products, promotions, recipeItems, settings, shopInfo, supplies, users } from "@/db/schema";
import { BASKET_DESCRIPTION, CATALOG_SEED, LEGACY_BASKET, RETIRED_PRODUCTS, type CatalogSeed } from "@/db/seed-catalog";
import {
  DEMO_PROMOTIONS,
  DAILY_PRODUCT_SEED,
  FEATURED_PRODUCT_SEED,
  HERO_IMAGE_ID,
  HERO_IMAGE_PATHNAME,
  LEGACY_FACEBOOK_URL,
  LEGACY_OPENING_HOURS,
  LEGACY_HERO_IMAGE_PATHNAME,
  SHOP_INFO_FILLABLE,
  SHOP_INFO_SEED,
  SHOP_LINKS,
  SITE_VIDEO_SEED,
} from "@/db/seed-site";
import { BASKET_THIRD_SCOOP, LEGACY_BASKET_RECIPE, RECIPE_SEED, SUPPLY_SEED, type RecipeSeed, type SupplySeed } from "@/db/seed-inventory";
import { ILLUSTRATION_PREFIX } from "@/modules/catalog/domain/product-image";
import type { PieceId } from "@/modules/site/domain/ice-cream-builder";
import { LoginSchema } from "@/modules/auth/application/login.dto";
import type { PasswordHasher } from "@/modules/auth/application/ports";
import type { Role } from "@/modules/auth/domain/roles";
import { DrizzleInventoryLedger } from "@/modules/inventory/infrastructure/drizzle-inventory-ledger";
import { DEFAULT_IVA_RATE_BP } from "@/modules/settings/domain/iva";
import type { Database, Tx } from "@/shared/db/client";
import { UnitOfWork } from "@/shared/db/uow";
import type { ImageStorage } from "@/shared/images/image-storage";
import { slugify } from "@/shared/text";

export { DEFAULT_IVA_RATE_BP };

const password = z.string().min(8, { message: "debe tener al menos 8 caracteres" }).max(256);

/** Seed input from SEED_* environment variables. Secrets never live in the repo. */
export const SeedEnvSchema = z.object({
  SEED_ADMIN_EMAIL: LoginSchema.shape.email,
  SEED_ADMIN_PASSWORD: password,
  SEED_CASHIER_EMAIL: LoginSchema.shape.email,
  SEED_CASHIER_PASSWORD: password,
});

export type SeedConfig = {
  admin: { email: string; password: string };
  cashier: { email: string; password: string };
};

/** Validates SEED_* variables; throws with every problem listed. */
export function seedConfigFromEnv(env: Record<string, string | undefined>): SeedConfig {
  const parsed = SeedEnvSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
    throw new Error(`Invalid seed configuration:\n  ${problems.join("\n  ")}`);
  }
  const e = parsed.data;
  return {
    admin: { email: e.SEED_ADMIN_EMAIL, password: e.SEED_ADMIN_PASSWORD },
    cashier: { email: e.SEED_CASHIER_EMAIL, password: e.SEED_CASHIER_PASSWORD },
  };
}

export type SeedResult = {
  usersCreated: string[];
  settingsCreated: boolean;
  invoiceSequenceCreated: boolean;
  categoriesCreated: number;
  productsCreated: number;
  /**
   * Pictures uploaded through ImageStorage: photos and illustrations of new
   * products, plus the illustrations of existing products still without a
   * picture (D-038) and the 1600 px photos replacing seeded 480 px ones (D-039).
   */
  imagesUploaded: number;
  /** Existing products whose NULL image_url received their illustration (D-038); a picture set in the panel is kept. */
  imagesFilled: number;
  /** Existing products whose seeded 480 px photo became the 1600 px one (D-039); a picture set in the panel is kept. */
  photosSharpened: number;
  suppliesCreated: number;
  /** INITIAL movements recorded for the opening stock of new supplies. */
  initialMovements: number;
  /** Products that had no recipe and received the demo one. */
  recipesCreated: number;
  /** The shop_info row (public site, D-031) was created by this run. */
  shopInfoCreated: boolean;
  /** The pre-redesign seeded hero was swapped for the current one (D-035). */
  heroImageReplaced: boolean;
  /** An existing shop_info row had empty public fields (or no video) and the seed filled them (D-037). */
  shopInfoFilled: boolean;
  /** Existing seeded products whose null description received the seed's (D-037). */
  descriptionsFilled: number;
  /** Demo promotions created (D-037); none when a promotion with the same title exists. */
  promotionsCreated: number;
  /** The seeded two-scoop waffle basket became the three-scoop one (D-039): description, recipe and version. */
  basketUpgraded: boolean;
  /** Retired products (RETIRED_PRODUCTS) deactivated by this run. */
  productsRetired: number;
};

/** Where the seed finds the catalogue pictures prepared by scripts/prepare-images.ts. */
export type SeedAssets = {
  manifest: ImageManifest;
  /** Reads a file by its path relative to assets/images. */
  read(path: string): Promise<Uint8Array>;
  /** Reads a file of assets/videos by name (the presentation video, D-037). */
  readVideo(file: string): Promise<Uint8Array>;
  /** Reads an illustration of public/brand/builder/ (D-038). */
  readIllustration(piece: PieceId): Promise<Uint8Array>;
};

export type SeedOptions = {
  images: ImageStorage;
  assets: SeedAssets;
  /** Defaults to the real catalogue; tests pass a broken one to prove the rollback. */
  catalog?: CatalogSeed;
  /** Defaults to the demo supplies and recipes (D-024); tests pass broken ones. */
  inventory?: { supplies: readonly SupplySeed[]; recipes: RecipeSeed };
};

/**
 * Variant of each picture stored for a product: 1600 px (D-039). The 480 px
 * one looked pixelated stretched over the home page's wide tiles; the 1600
 * px WebP weighs about 55 KB.
 */
const PRODUCT_IMAGE_WIDTH = 1600;

/** Pathname of a seeded product picture; stable, so a re-run overwrites instead of duplicating. */
export function seedImagePathname(categorySlug: string, productName: string): string {
  return `catalog/seed/${categorySlug}/${slugify(productName)}-${PRODUCT_IMAGE_WIDTH}.webp`;
}

/** Pathname the seed used for the 480 px picture before D-039. */
export function legacySeedImagePathname(categorySlug: string, productName: string): string {
  return `catalog/seed/${categorySlug}/${slugify(productName)}.webp`;
}

/** Whether `url` (on Blob or the local /uploads) is the file at `pathname`. */
const isFileAt = (url: string | null | undefined, pathname: string) => !!url && new URL(url, "http://local").pathname.endsWith(`/${pathname}`);

/** Pathname of a seeded product illustration (D-038): fixed, under its own prefix so the UI can draw it whole. */
export function seedIllustrationPathname(categorySlug: string, productName: string): string {
  return `${ILLUSTRATION_PREFIX}${categorySlug}/${slugify(productName)}.webp`;
}

/**
 * Uploads the pictures of products that do not exist yet (their photo or,
 * without one, their illustration) and the illustrations of existing products
 * whose image_url is still NULL (D-038). Returns the URLs by "slug/name":
 * `created` for the INSERT, `fill` for the conditional UPDATE. Runs before the
 * transaction: network I/O must not hold the write lock, and a failed upload
 * leaves the database untouched.
 */
async function uploadMissingImages(database: Database, catalog: CatalogSeed, { images, assets }: SeedOptions) {
  const existing = new Map(
    (
      await database.db
        .select({ slug: categories.slug, name: products.name, imageUrl: products.imageUrl })
        .from(products)
        .innerJoin(categories, eq(categories.id, products.categoryId))
    ).map((p) => [`${p.slug}/${p.name}`, p.imageUrl]),
  );
  const byId = new Map(assets.manifest.images.map((image) => [image.id, image]));
  const created = new Map<string, string>();
  const fill = new Map<string, string>();
  const sharper = new Map<string, { from: string; to: string }>();
  for (const category of catalog) {
    for (const product of category.products) {
      const key = `${category.slug}/${product.name}`;
      const exists = existing.has(key);
      const current = existing.get(key);
      if (product.image && exists && isFileAt(current, legacySeedImagePathname(category.slug, product.name))) {
        // Still the seeded 480 px photo (D-039): upload the 1600 px one; the UPDATE is conditional on this URL.
        const image = byId.get(product.image);
        if (!image) throw new Error(`Seed image "${product.image}" is not in assets/images/manifest.json; run pnpm prepare-images`);
        const { url } = await images.put({
          pathname: seedImagePathname(category.slug, product.name),
          data: await assets.read(image.variants[PRODUCT_IMAGE_WIDTH].path),
          contentType: "image/webp",
        });
        sharper.set(key, { from: current!, to: url });
      } else if (product.image && !exists) {
        const image = byId.get(product.image);
        if (!image) throw new Error(`Seed image "${product.image}" is not in assets/images/manifest.json; run pnpm prepare-images`);
        const { url } = await images.put({
          pathname: seedImagePathname(category.slug, product.name),
          data: await assets.read(image.variants[PRODUCT_IMAGE_WIDTH].path),
          contentType: "image/webp",
        });
        created.set(key, url);
      } else if (product.illustration && (!exists || existing.get(key) === null)) {
        const { url } = await images.put({
          pathname: seedIllustrationPathname(category.slug, product.name),
          data: await assets.readIllustration(product.illustration),
          contentType: "image/webp",
        });
        (exists ? fill : created).set(key, url);
      }
    }
  }
  return { created, fill, sharper };
}

/**
 * Swaps the seeded 480 px photos for the 1600 px ones (D-039), each UPDATE
 * conditional on the old URL, so a picture set in the panel meanwhile is
 * kept. A picture, not a price, name or recipe: the version stays (D-011).
 */
async function sharpenPhotos(tx: Tx, sharper: ReadonlyMap<string, { from: string; to: string }>, categoryIds: Map<string, number>): Promise<number> {
  let sharpened = 0;
  for (const [key, { from, to }] of sharper) {
    const [slug, ...name] = key.split("/");
    const categoryId = categoryIds.get(slug);
    if (categoryId === undefined) continue;
    const result = await tx
      .update(products)
      .set({ imageUrl: to, updatedAt: sql`MAX(${DB_NOW_MS}, ${products.updatedAt} + 1)` })
      .where(and(eq(products.categoryId, categoryId), eq(products.name, name.join("/")), eq(products.imageUrl, from)))
      .run();
    sharpened += result.rowsAffected;
  }
  return sharpened;
}

/**
 * Gives existing products without a picture their illustration (D-038):
 * one UPDATE each, conditional on image_url still being NULL, so a picture
 * uploaded in the panel meanwhile is kept. Not a price, name or recipe change,
 * so the version stays (D-011).
 */
async function fillImages(tx: Tx, fill: ReadonlyMap<string, string>, categoryIds: Map<string, number>): Promise<number> {
  let filled = 0;
  for (const [key, url] of fill) {
    const [slug, ...name] = key.split("/");
    const categoryId = categoryIds.get(slug);
    if (categoryId === undefined) continue;
    const result = await tx
      .update(products)
      .set({ imageUrl: url, updatedAt: sql`MAX(${DB_NOW_MS}, ${products.updatedAt} + 1)` })
      .where(and(eq(products.categoryId, categoryId), eq(products.name, name.join("/")), isNull(products.imageUrl)))
      .run();
    filled += result.rowsAffected;
  }
  return filled;
}

/**
 * Uploads the site's hero picture while shop_info does not exist yet, or
 * still holds the hero seeded before the redesign (`replaces`), before the
 * transaction for the same reason as the catalogue pictures.
 */
async function uploadHeroIfNeeded(database: Database, { images, assets }: SeedOptions): Promise<{ url: string; replaces: string | null } | null> {
  const [existing] = await database.db.select({ heroImageUrl: shopInfo.heroImageUrl }).from(shopInfo).limit(1);
  const legacy = existing?.heroImageUrl?.endsWith(`/${LEGACY_HERO_IMAGE_PATHNAME}`) ? existing.heroImageUrl : null;
  if (existing && !legacy) return null;
  const image = assets.manifest.images.find((i) => i.id === HERO_IMAGE_ID);
  if (!image) throw new Error(`Seed image "${HERO_IMAGE_ID}" is not in assets/images/manifest.json; run pnpm prepare-images`);
  const { url } = await images.put({ pathname: HERO_IMAGE_PATHNAME, data: await assets.read(image.variants[1600].path), contentType: "image/webp" });
  return { url, replaces: legacy };
}

type SiteVideoUrls = { videoMp4Url: string; videoWebmUrl: string; videoPosterUrl: string };

/**
 * Uploads the presentation video (both renditions and the poster) while
 * shop_info does not exist yet or has no video, before the transaction like
 * the pictures. Stable pathnames, so a re-run overwrites (D-037).
 */
async function uploadVideoIfNeeded(database: Database, { images, assets }: SeedOptions): Promise<SiteVideoUrls | null> {
  const [existing] = await database.db
    .select({ mp4: shopInfo.videoMp4Url, webm: shopInfo.videoWebmUrl, poster: shopInfo.videoPosterUrl })
    .from(shopInfo)
    .limit(1);
  if (existing?.mp4 && existing.webm && existing.poster) return null;
  const put = async ({ file, pathname, contentType }: (typeof SITE_VIDEO_SEED)[keyof typeof SITE_VIDEO_SEED]) =>
    (await images.put({ pathname, data: await assets.readVideo(file), contentType })).url;
  return {
    videoMp4Url: await put(SITE_VIDEO_SEED.mp4),
    videoWebmUrl: await put(SITE_VIDEO_SEED.webm),
    videoPosterUrl: await put(SITE_VIDEO_SEED.poster),
  };
}

/**
 * Picks the demo's «Helado del día» (D-045) while none is set, so a fresh demo
 * shows the card. Leaves updated_at alone: the main site form's token must not move.
 */
async function seedDailyPick(tx: Tx): Promise<void> {
  const product = tx
    .select({ id: products.id })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .where(and(eq(categories.slug, DAILY_PRODUCT_SEED.categorySlug), eq(products.name, DAILY_PRODUCT_SEED.name)));
  await tx
    .update(shopInfo)
    .set({ dailyProductId: sql`(${product})`, dailyNote: DAILY_PRODUCT_SEED.note })
    .where(and(eq(shopInfo.id, 1), isNull(shopInfo.dailyProductId)))
    .run();
}

/**
 * Fills the public fields of an existing shop_info row that are still null,
 * swaps the Facebook link seeded before D-037 for the current one and sets
 * the video if missing. One UPDATE, conditional on there being something to
 * fill, that moves the concurrency token like a panel save. Values the
 * administrator set are never overwritten.
 */
async function fillShopInfo(tx: Tx, video: SiteVideoUrls | null): Promise<boolean> {
  const set: Record<string, SQL> = {};
  const needed: SQL[] = [];
  for (const key of SHOP_INFO_FILLABLE) {
    const column = shopInfo[key];
    set[key] = sql`coalesce(${column}, ${SHOP_INFO_SEED[key]})`;
    needed.push(isNull(column));
  }
  set.facebookUrl = sql`CASE WHEN ${shopInfo.facebookUrl} IS NULL OR ${shopInfo.facebookUrl} = ${LEGACY_FACEBOOK_URL} THEN ${SHOP_LINKS.facebookUrl} ELSE ${shopInfo.facebookUrl} END`;
  needed.push(eq(shopInfo.facebookUrl, LEGACY_FACEBOOK_URL));
  set.openingHours = sql`CASE WHEN ${shopInfo.openingHours} IS NULL OR ${shopInfo.openingHours} = ${LEGACY_OPENING_HOURS} THEN ${SHOP_INFO_SEED.openingHours} ELSE ${shopInfo.openingHours} END`;
  needed.push(eq(shopInfo.openingHours, LEGACY_OPENING_HOURS));
  if (video) {
    for (const [key, url] of Object.entries(video) as [keyof SiteVideoUrls, string][]) {
      set[key] = sql`coalesce(${shopInfo[key]}, ${url})`;
      needed.push(isNull(shopInfo[key]));
    }
  }
  const result = await tx
    .update(shopInfo)
    .set({ ...set, updatedAt: sql`MAX(${DB_NOW_MS}, ${shopInfo.updatedAt} + 1)` })
    .where(and(eq(shopInfo.id, 1), or(...needed)))
    .run();
  return result.rowsAffected === 1;
}

/**
 * Gives the seed's description to existing seeded products that have none
 * (D-037): a description the administrator wrote is kept. Not a recipe,
 * price or name change, so the version stays (D-011).
 */
async function fillDescriptions(tx: Tx, catalog: CatalogSeed, categoryIds: Map<string, number>): Promise<number> {
  let filled = 0;
  for (const category of catalog) {
    const categoryId = categoryIds.get(category.slug);
    if (categoryId === undefined) continue;
    for (const product of category.products) {
      if (!product.description) continue;
      const result = await tx
        .update(products)
        .set({ description: product.description, updatedAt: sql`MAX(${DB_NOW_MS}, ${products.updatedAt} + 1)` })
        .where(and(eq(products.categoryId, categoryId), eq(products.name, product.name), isNull(products.description)))
        .run();
      filled += result.rowsAffected;
    }
  }
  return filled;
}

/** Deactivates the products the seed retired (RETIRED_PRODUCTS) where they are still active; never deletes them. */
async function retireProducts(tx: Tx): Promise<number> {
  let retired = 0;
  for (const { categorySlug, name } of RETIRED_PRODUCTS) {
    const [row] = await tx
      .select({ id: products.id })
      .from(products)
      .innerJoin(categories, eq(categories.id, products.categoryId))
      .where(and(eq(categories.slug, categorySlug), eq(products.name, name), eq(products.active, true)));
    if (!row) continue;
    // Deactivating bumps the version like a panel save, so a stale quote is detected (D-011).
    await tx.update(products).set({ active: false, version: sql`${products.version} + 1` }).where(eq(products.id, row.id));
    retired += 1;
  }
  return retired;
}

/**
 * Turns the seeded two-scoop waffle basket into the three-scoop one (D-039):
 * new description, a third scoop in its recipe and the version bumped, as a
 * recipe change (D-011); the price stays. Only while both its description and
 * its recipe are still exactly the seeded ones, so anything edited in the
 * panel is kept; a second run finds nothing to do. A basket created by this
 * very run already is the current seed's.
 */
async function upgradeBasket(tx: Tx, createdProductIds: ReadonlySet<number>): Promise<boolean> {
  const [basket] = await tx
    .select({ id: products.id, description: products.description })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .where(and(eq(categories.slug, LEGACY_BASKET.categorySlug), eq(products.name, LEGACY_BASKET.name)));
  if (!basket || createdProductIds.has(basket.id) || basket.description !== LEGACY_BASKET.description) return false;
  const recipe = await tx
    .select({ name: supplies.name, quantity: recipeItems.quantity })
    .from(recipeItems)
    .innerJoin(supplies, eq(supplies.id, recipeItems.supplyId))
    .where(eq(recipeItems.productId, basket.id));
  const asText = (lines: readonly (readonly [string, number])[]) => lines.map(([name, quantity]) => `${name}=${quantity}`).sort().join("|");
  if (asText(recipe.map((r) => [r.name, r.quantity] as const)) !== asText(LEGACY_BASKET_RECIPE)) return false;
  const [third] = await tx.select({ id: supplies.id }).from(supplies).where(eq(supplies.name, BASKET_THIRD_SCOOP[0]));
  if (!third) return false;
  const updated = await tx
    .update(products)
    .set({ description: BASKET_DESCRIPTION, version: sql`${products.version} + 1`, updatedAt: sql`MAX(${DB_NOW_MS}, ${products.updatedAt} + 1)` })
    .where(and(eq(products.id, basket.id), eq(products.description, LEGACY_BASKET.description)))
    .run();
  if (updated.rowsAffected !== 1) return false;
  await tx.insert(recipeItems).values({ productId: basket.id, supplyId: third.id, quantity: BASKET_THIRD_SCOOP[1] });
  return true;
}

/** Creates the demo promotions whose title does not exist yet (D-037), active and with no window. */
async function seedDemoPromotions(tx: Tx): Promise<number> {
  const titles: string[] = DEMO_PROMOTIONS.map((p) => p.title);
  const existing = new Set((await tx.select({ title: promotions.title }).from(promotions).where(inArray(promotions.title, titles))).map((p) => p.title));
  const missing = DEMO_PROMOTIONS.filter((p) => !existing.has(p.title));
  if (missing.length) await tx.insert(promotions).values(missing.map(({ title, description, sortOrder }) => ({ title, description, sortOrder })));
  return missing.length;
}

/**
 * Creates the demo admin and cashier, the settings row (IVA 15 %), the
 * invoice sequence, the catalogue, the supplies with their opening stock and
 * the recipes and the shop's public information, in one transaction. Idempotent:
 * existing rows are left as they are (a second run neither duplicates nor
 * resets passwords, IVA, prices, stock or recipes edited in the panel).
 */
export async function runSeed(database: Database, config: SeedConfig, hasher: PasswordHasher, options: SeedOptions): Promise<SeedResult> {
  const catalog = options.catalog ?? CATALOG_SEED;
  const demoUsers: { email: string; name: string; role: Role; password: string }[] = [
    { ...config.admin, name: "Administración", role: "ADMIN" },
    { ...config.cashier, name: "Caja", role: "CASHIER" },
  ];
  // scrypt is slow on purpose: hash before taking the write lock.
  const rows = await Promise.all(
    demoUsers.map(async ({ password: plain, ...user }) => ({ ...user, passwordHash: await hasher.hash(plain) })),
  );
  const imageUrls = await uploadMissingImages(database, catalog, options);
  const hero = await uploadHeroIfNeeded(database, options);
  const video = await uploadVideoIfNeeded(database, options);

  return new UnitOfWork(database.db).write(async (tx) => {
    const created = await tx.insert(users).values(rows).onConflictDoNothing({ target: users.email }).returning({ email: users.email });
    const s = await tx.insert(settings).values({ id: 1, ivaRateBp: DEFAULT_IVA_RATE_BP }).onConflictDoNothing().returning({ id: settings.id });
    const seq = await tx.insert(invoiceSequence).values({ id: 1 }).onConflictDoNothing().returning({ id: invoiceSequence.id });

    const newCategories = await tx
      .insert(categories)
      .values(catalog.map(({ slug, name, sortOrder }) => ({ slug, name, sortOrder })))
      .onConflictDoNothing({ target: categories.slug })
      .returning({ id: categories.id });
    const ids = new Map((await tx.select({ id: categories.id, slug: categories.slug }).from(categories)).map((c) => [c.slug, c.id]));
    const productRows = catalog.flatMap((category) =>
      category.products.map((p) => ({
        categoryId: ids.get(category.slug)!,
        name: p.name,
        description: p.description ?? null,
        priceCents: p.priceCents,
        imageUrl: imageUrls.created.get(`${category.slug}/${p.name}`) ?? null,
      })),
    );
    const newProducts = await tx
      .insert(products)
      .values(productRows)
      .onConflictDoNothing({ target: [products.categoryId, products.name] })
      .returning({ id: products.id });

    // After the products, so a new row can point at the featured one.
    const [featured] = await tx
      .select({ id: products.id })
      .from(products)
      .innerJoin(categories, eq(categories.id, products.categoryId))
      .where(and(eq(categories.slug, FEATURED_PRODUCT_SEED.categorySlug), eq(products.name, FEATURED_PRODUCT_SEED.name)));
    const shop = await tx
      .insert(shopInfo)
      .values({ id: 1, ...SHOP_INFO_SEED, ...video, heroImageUrl: hero?.url ?? null, featuredProductId: featured?.id ?? null })
      .onConflictDoNothing()
      .returning({ id: shopInfo.id });
    // Conditional on the old value, so a hero changed in the panel meanwhile is kept; the token moves like a panel save.
    const replaced = hero?.replaces
      ? await tx
          .update(shopInfo)
          .set({ heroImageUrl: hero.url, updatedAt: sql`MAX(${DB_NOW_MS}, ${shopInfo.updatedAt} + 1)` })
          .where(and(eq(shopInfo.id, 1), eq(shopInfo.heroImageUrl, hero.replaces)))
          .run()
      : null;
    const filled = shop.length === 0 && (await fillShopInfo(tx, video));
    await seedDailyPick(tx);
    const descriptionsFilled = await fillDescriptions(tx, catalog, ids);
    const imagesFilled = await fillImages(tx, imageUrls.fill, ids);
    const photosSharpened = await sharpenPhotos(tx, imageUrls.sharper, ids);
    const promotionsCreated = await seedDemoPromotions(tx);

    const inventory = await seedInventory(tx, options.inventory ?? { supplies: SUPPLY_SEED, recipes: RECIPE_SEED }, new Set(newProducts.map((p) => p.id)));
    const basketUpgraded = await upgradeBasket(tx, new Set(newProducts.map((p) => p.id)));
    const productsRetired = await retireProducts(tx);

    return {
      ...inventory,
      usersCreated: created.map((u) => u.email),
      settingsCreated: s.length === 1,
      invoiceSequenceCreated: seq.length === 1,
      shopInfoCreated: shop.length === 1,
      heroImageReplaced: (replaced?.rowsAffected ?? 0) === 1,
      shopInfoFilled: filled,
      descriptionsFilled,
      promotionsCreated,
      basketUpgraded,
      productsRetired,
      categoriesCreated: newCategories.length,
      productsCreated: newProducts.length,
      imagesUploaded: imageUrls.created.size + imageUrls.fill.size + imageUrls.sharper.size,
      imagesFilled,
      photosSharpened,
    };
  });
}

/**
 * Supplies with their opening stock (one INITIAL movement each, through the
 * ledger, T10) and the demo recipes, inside the seed's transaction. Only new
 * supplies get stock, and only products with no recipe get one, so a re-run
 * never touches stock or recipes edited in the panel. Giving a recipe to a
 * product that already existed bumps its version (a recipe change, D-011).
 */
async function seedInventory(tx: Tx, seed: NonNullable<SeedOptions["inventory"]>, createdProductIds: ReadonlySet<number>) {
  const newSupplies = seed.supplies.length
    ? await tx
        .insert(supplies)
        .values(seed.supplies.map(({ name, unit, minStock }) => ({ name, unit, minStock })))
        .onConflictDoNothing({ target: supplies.name })
        .returning({ id: supplies.id, name: supplies.name })
    : [];
  const ledger = new DrizzleInventoryLedger(tx);
  const stockByName = new Map(seed.supplies.map((s) => [s.name, s.stock]));
  let initialMovements = 0;
  for (const supply of newSupplies) {
    const stock = stockByName.get(supply.name)!;
    if (stock === 0) continue;
    await ledger.receive({ supplyId: supply.id, quantity: stock, type: "INITIAL", reason: "Stock inicial (seed)", userId: null });
    initialMovements++;
  }

  const supplyIds = new Map((await tx.select({ id: supplies.id, name: supplies.name }).from(supplies)).map((s) => [s.name, s.id]));
  const productIds = new Map(
    (
      await tx
        .select({ id: products.id, slug: categories.slug, name: products.name })
        .from(products)
        .innerJoin(categories, eq(categories.id, products.categoryId))
    ).map((p) => [`${p.slug}/${p.name}`, p.id]),
  );
  const withRecipe = new Set((await tx.selectDistinct({ id: recipeItems.productId }).from(recipeItems)).map((r) => r.id));

  const rows: { productId: number; supplyId: number; quantity: number }[] = [];
  const recipeProducts: number[] = [];
  for (const [key, lines] of Object.entries(seed.recipes)) {
    const productId = productIds.get(key);
    if (productId === undefined) throw new Error(`Seed recipe for unknown product "${key}"`);
    if (withRecipe.has(productId)) continue;
    recipeProducts.push(productId);
    for (const [supplyName, quantity] of lines) {
      const supplyId = supplyIds.get(supplyName);
      if (supplyId === undefined) throw new Error(`Seed recipe "${key}" uses unknown supply "${supplyName}"`);
      rows.push({ productId, supplyId, quantity });
    }
  }
  if (rows.length) await tx.insert(recipeItems).values(rows);
  const existing = recipeProducts.filter((id) => !createdProductIds.has(id));
  if (existing.length) {
    await tx.update(products).set({ version: sql`${products.version} + 1` }).where(inArray(products.id, existing));
  }
  return { suppliesCreated: newSupplies.length, initialMovements, recipesCreated: recipeProducts.length };
}

/**
 * Reads the committed manifest and pictures from `rootDir` (assets/images),
 * the presentation video from `videoDir` (assets/videos by default) and the
 * builder's illustrations from `illustrationDir` (public/brand/builder).
 */
export function fileSeedAssets(
  rootDir: string,
  videoDir: string = join(rootDir, "..", "videos"),
  illustrationDir: string = join(rootDir, "..", "..", "public", "brand", "builder"),
): SeedAssets {
  return {
    manifest: JSON.parse(readFileSync(join(rootDir, "manifest.json"), "utf8")) as ImageManifest,
    read: async (path) => new Uint8Array(await readFile(join(rootDir, path))),
    readVideo: async (file) => new Uint8Array(await readFile(join(videoDir, file))),
    readIllustration: async (piece) => new Uint8Array(await readFile(join(illustrationDir, `${piece}.webp`))),
  };
}
