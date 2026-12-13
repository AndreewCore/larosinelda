import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { ImageManifest } from "@/db/image-manifest";
import { DB_NOW_MS } from "@/db/schema/_columns";
import { categories, invoiceSequence, products, recipeItems, settings, shopInfo, supplies, users } from "@/db/schema";
import { CATALOG_SEED, type CatalogSeed } from "@/db/seed-catalog";
import { FEATURED_PRODUCT_SEED, HERO_IMAGE_ID, HERO_IMAGE_PATHNAME, LEGACY_HERO_IMAGE_PATHNAME, SHOP_INFO_SEED } from "@/db/seed-site";
import { RECIPE_SEED, SUPPLY_SEED, type RecipeSeed, type SupplySeed } from "@/db/seed-inventory";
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
  /** Pictures uploaded through ImageStorage (only for products that did not exist yet). */
  imagesUploaded: number;
  suppliesCreated: number;
  /** INITIAL movements recorded for the opening stock of new supplies. */
  initialMovements: number;
  /** Products that had no recipe and received the demo one. */
  recipesCreated: number;
  /** The shop_info row (public site, D-031) was created by this run. */
  shopInfoCreated: boolean;
  /** The pre-redesign seeded hero was swapped for the current one (D-035). */
  heroImageReplaced: boolean;
};

/** Where the seed finds the catalogue pictures prepared by scripts/prepare-images.ts. */
export type SeedAssets = {
  manifest: ImageManifest;
  /** Reads a file by its path relative to assets/images. */
  read(path: string): Promise<Uint8Array>;
};

export type SeedOptions = {
  images: ImageStorage;
  assets: SeedAssets;
  /** Defaults to the real catalogue; tests pass a broken one to prove the rollback. */
  catalog?: CatalogSeed;
  /** Defaults to the demo supplies and recipes (D-024); tests pass broken ones. */
  inventory?: { supplies: readonly SupplySeed[]; recipes: RecipeSeed };
};

/** Variant of each picture stored for a product: cards and lists never need more than 480 px. */
const PRODUCT_IMAGE_WIDTH = 480;

/** Pathname of a seeded product picture; stable, so a re-run overwrites instead of duplicating. */
function seedImagePathname(categorySlug: string, productName: string): string {
  return `catalog/seed/${categorySlug}/${slugify(productName)}.webp`;
}

/**
 * Uploads the pictures of products that do not exist yet and returns their
 * URLs by "slug/name". Runs before the transaction: network I/O must not
 * hold the write lock, and a failed upload leaves the database untouched.
 */
async function uploadMissingImages(database: Database, catalog: CatalogSeed, { images, assets }: SeedOptions) {
  const existing = new Set(
    (
      await database.db
        .select({ slug: categories.slug, name: products.name })
        .from(products)
        .innerJoin(categories, eq(categories.id, products.categoryId))
    ).map((p) => `${p.slug}/${p.name}`),
  );
  const byId = new Map(assets.manifest.images.map((image) => [image.id, image]));
  const urls = new Map<string, string>();
  for (const category of catalog) {
    for (const product of category.products) {
      const key = `${category.slug}/${product.name}`;
      if (!product.image || existing.has(key)) continue;
      const image = byId.get(product.image);
      if (!image) throw new Error(`Seed image "${product.image}" is not in assets/images/manifest.json; run pnpm prepare-images`);
      const { url } = await images.put({
        pathname: seedImagePathname(category.slug, product.name),
        data: await assets.read(image.variants[PRODUCT_IMAGE_WIDTH].path),
        contentType: "image/webp",
      });
      urls.set(key, url);
    }
  }
  return urls;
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
        imageUrl: imageUrls.get(`${category.slug}/${p.name}`) ?? null,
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
      .values({ id: 1, ...SHOP_INFO_SEED, heroImageUrl: hero?.url ?? null, featuredProductId: featured?.id ?? null })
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

    const inventory = await seedInventory(tx, options.inventory ?? { supplies: SUPPLY_SEED, recipes: RECIPE_SEED }, new Set(newProducts.map((p) => p.id)));

    return {
      ...inventory,
      usersCreated: created.map((u) => u.email),
      settingsCreated: s.length === 1,
      invoiceSequenceCreated: seq.length === 1,
      shopInfoCreated: shop.length === 1,
      heroImageReplaced: (replaced?.rowsAffected ?? 0) === 1,
      categoriesCreated: newCategories.length,
      productsCreated: newProducts.length,
      imagesUploaded: imageUrls.size,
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

/** Reads the committed manifest and pictures from `rootDir` (assets/images). */
export function fileSeedAssets(rootDir: string): SeedAssets {
  return {
    manifest: JSON.parse(readFileSync(join(rootDir, "manifest.json"), "utf8")) as ImageManifest,
    read: async (path) => new Uint8Array(await readFile(join(rootDir, path))),
  };
}
