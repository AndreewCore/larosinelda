import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { ImageManifest } from "@/db/image-manifest";
import { categories, invoiceSequence, products, settings, users } from "@/db/schema";
import { CATALOG_SEED, type CatalogSeed } from "@/db/seed-catalog";
import { LoginSchema } from "@/modules/auth/application/login.dto";
import type { PasswordHasher } from "@/modules/auth/application/ports";
import type { Role } from "@/modules/auth/domain/roles";
import { DEFAULT_IVA_RATE_BP } from "@/modules/settings/domain/iva";
import type { Database } from "@/shared/db/client";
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
 * Creates the demo admin and cashier, the settings row (IVA 15 %), the
 * invoice sequence and the catalogue, in one transaction. Idempotent:
 * existing rows are left as they are (a second run neither duplicates nor
 * resets passwords, IVA, or prices edited in the panel).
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

    return {
      usersCreated: created.map((u) => u.email),
      settingsCreated: s.length === 1,
      invoiceSequenceCreated: seq.length === 1,
      categoriesCreated: newCategories.length,
      productsCreated: newProducts.length,
      imagesUploaded: imageUrls.size,
    };
  });
}

/** Reads the committed manifest and pictures from `rootDir` (assets/images). */
export function fileSeedAssets(rootDir: string): SeedAssets {
  return {
    manifest: JSON.parse(readFileSync(join(rootDir, "manifest.json"), "utf8")) as ImageManifest,
    read: async (path) => new Uint8Array(await readFile(join(rootDir, path))),
  };
}
