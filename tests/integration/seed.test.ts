import { fileURLToPath } from "node:url";
import { asc, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { categories, invoiceSequence, products, settings, users } from "@/db/schema";
import { fileSeedAssets, runSeed, seedConfigFromEnv, type SeedConfig, type SeedOptions } from "@/db/seed";
import { CATALOG_SEED, type CatalogSeed } from "@/db/seed-catalog";
import { ScryptPasswordHasher } from "@/modules/auth/infrastructure/scrypt-password-hasher";
import { FakeImageStorage } from "@/shared/images/adapters";
import { createTestDatabase, type TestDatabase } from "./helpers/test-db";

const hasher = new ScryptPasswordHasher({ N: 2 ** 10, r: 8, p: 1, keyLength: 32, saltLength: 16 });
const config: SeedConfig = seedConfigFromEnv({
  SEED_ADMIN_EMAIL: " Admin@Rosinelda.TEST ",
  SEED_ADMIN_PASSWORD: "admin-demo-123",
  SEED_CASHIER_EMAIL: "cajero@rosinelda.test",
  SEED_CASHIER_PASSWORD: "cajero-demo-123",
});

const assets = fileSeedAssets(fileURLToPath(new URL("../../assets/images", import.meta.url)));
const PRODUCT_COUNT = CATALOG_SEED.reduce((n, c) => n + c.products.length, 0);
const PHOTO_COUNT = CATALOG_SEED.reduce((n, c) => n + c.products.filter((p) => p.image).length, 0);

let t: TestDatabase;
let images: FakeImageStorage;
let options: SeedOptions;
beforeEach(async () => {
  t = await createTestDatabase();
  images = new FakeImageStorage();
  options = { images, assets };
});
afterEach(() => t.close());

/** Row counts of every table the seed writes. */
async function counts() {
  const [u, s, q, c, p] = await Promise.all([
    t.db.$count(users),
    t.db.$count(settings),
    t.db.$count(invoiceSequence),
    t.db.$count(categories),
    t.db.$count(products),
  ]);
  return { users: u, settings: s, sequence: q, categories: c, products: p };
}

describe("seed", () => {
  it("creates the demo admin and cashier, settings with IVA 15 % and the invoice sequence", async () => {
    const result = await runSeed(t, config, hasher, options);
    expect(result).toEqual({
      usersCreated: ["admin@rosinelda.test", "cajero@rosinelda.test"],
      settingsCreated: true,
      invoiceSequenceCreated: true,
      categoriesCreated: CATALOG_SEED.length,
      productsCreated: PRODUCT_COUNT,
      imagesUploaded: PHOTO_COUNT,
    });
    const rows = await t.db.select().from(users);
    expect(rows.map((u) => [u.email, u.role, u.active])).toEqual([
      ["admin@rosinelda.test", "ADMIN", true],
      ["cajero@rosinelda.test", "CASHIER", true],
    ]);
    for (const u of rows) expect(u.passwordHash).toMatch(/^scrypt\$/);
    expect(await hasher.verify("admin-demo-123", rows[0].passwordHash)).toBe(true);
    expect(await t.db.select().from(settings)).toMatchObject([{ id: 1, ivaRateBp: 1500, version: 1 }]);
    expect(await t.db.select().from(invoiceSequence)).toMatchObject([{ id: 1, lastValue: 0 }]);
  });

  it("running it twice duplicates nothing and changes nothing", async () => {
    await runSeed(t, config, hasher, options);
    const snapshot = async () => ({
      users: await t.db.select().from(users),
      settings: await t.db.select().from(settings),
      sequence: await t.db.select().from(invoiceSequence),
      categories: await t.db.select().from(categories),
      products: await t.db.select().from(products),
    });
    const before = await snapshot();
    const uploadsBefore = images.files.size;
    const second = await runSeed(t, config, hasher, options);
    expect(second).toEqual({
      usersCreated: [],
      settingsCreated: false,
      invoiceSequenceCreated: false,
      categoriesCreated: 0,
      productsCreated: 0,
      imagesUploaded: 0,
    });
    expect(await snapshot()).toEqual(before); // same rows, same password hashes, same catalogue
    expect(images.files.size).toBe(uploadsBefore);
  });

  it("rejects missing or weak SEED_* variables, naming each one", () => {
    expect(() => seedConfigFromEnv({ SEED_ADMIN_EMAIL: "no-es-correo", SEED_ADMIN_PASSWORD: "corta" })).toThrow(
      /SEED_ADMIN_EMAIL[\s\S]*SEED_ADMIN_PASSWORD[\s\S]*SEED_CASHIER_EMAIL[\s\S]*SEED_CASHIER_PASSWORD/,
    );
  });
});

describe("seed: catalogue (R9)", () => {
  it("creates every category and product, with photos uploaded through ImageStorage and NULL for the rest", async () => {
    await runSeed(t, config, hasher, options);
    const rows = await t.db
      .select({ slug: categories.slug, name: products.name, priceCents: products.priceCents, imageUrl: products.imageUrl, active: products.active, version: products.version })
      .from(products)
      .innerJoin(categories, eq(categories.id, products.categoryId))
      .orderBy(asc(products.id));
    expect(rows).toHaveLength(PRODUCT_COUNT);
    for (const category of CATALOG_SEED) {
      for (const p of category.products) {
        const row = rows.find((r) => r.slug === category.slug && r.name === p.name)!;
        expect(row).toMatchObject({ priceCents: p.priceCents, active: true, version: 1 });
        if (p.image) {
          expect(row.imageUrl).toBe(`${FakeImageStorage.BASE_URL}catalog/seed/${category.slug}/${row.imageUrl!.split("/").pop()}`);
          const stored = images.files.get(row.imageUrl!.slice(FakeImageStorage.BASE_URL.length))!;
          expect(stored.contentType).toBe("image/webp");
          expect(new TextDecoder().decode(stored.data.slice(8, 12))).toBe("WEBP");
        } else {
          expect(row.imageUrl).toBeNull();
        }
      }
    }
    // The categories the rules name are all there.
    expect((await t.db.select({ slug: categories.slug }).from(categories)).map((c) => c.slug)).toEqual(
      expect.arrayContaining(["sabores", "conos", "copas", "toppings", "bebidas"]),
    );
  });

  it("keeps prices edited in the panel on a re-run", async () => {
    await runSeed(t, config, hasher, options);
    await t.db.update(products).set({ priceCents: 999 }).where(eq(products.name, "Copa Mix"));
    await runSeed(t, config, hasher, options);
    const [row] = await t.db.select({ priceCents: products.priceCents }).from(products).where(eq(products.name, "Copa Mix"));
    expect(row.priceCents).toBe(999);
  });

  it("a failure in the middle of the transaction rolls everything back, users and settings included", async () => {
    const broken: CatalogSeed = [
      ...CATALOG_SEED,
      { slug: "rota", name: "Rota", sortOrder: 99, products: [{ name: "Precio inválido", priceCents: -1 }] },
    ];
    await expect(runSeed(t, config, hasher, { ...options, catalog: broken })).rejects.toThrow();
    expect(await counts()).toEqual({ users: 0, settings: 0, sequence: 0, categories: 0, products: 0 });
    // A clean run afterwards still works.
    await runSeed(t, config, hasher, options);
    expect((await counts()).products).toBe(PRODUCT_COUNT);
  });

  it("an image upload failure stops the seed before any database write", async () => {
    images.failWith = new Error("blob unavailable");
    await expect(runSeed(t, config, hasher, options)).rejects.toThrow("blob unavailable");
    expect(await counts()).toEqual({ users: 0, settings: 0, sequence: 0, categories: 0, products: 0 });
  });

  it("names the missing picture when the manifest is out of date", async () => {
    const stale: CatalogSeed = [{ slug: "x", name: "X", sortOrder: 1, products: [{ name: "Y", priceCents: 1, image: "products/no-existe/a" }] }];
    await expect(runSeed(t, config, hasher, { ...options, catalog: stale })).rejects.toThrow(/products\/no-existe\/a.*prepare-images/);
  });
});
