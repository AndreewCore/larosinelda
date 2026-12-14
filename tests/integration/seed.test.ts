import { fileURLToPath } from "node:url";
import { asc, eq, sql } from "drizzle-orm";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { categories, inventoryMovements, invoiceSequence, products, recipeItems, settings, shopInfo, supplies, users } from "@/db/schema";
import { fileSeedAssets, legacySeedImagePathname, runSeed, seedConfigFromEnv, seedIllustrationPathname, seedImagePathname, type SeedConfig, type SeedOptions } from "@/db/seed";
import { BASKET_DESCRIPTION, CATALOG_SEED, LEGACY_BASKET, type CatalogSeed } from "@/db/seed-catalog";
import { LEGACY_BASKET_RECIPE, RECIPE_SEED, SUPPLY_SEED, type RecipeSeed } from "@/db/seed-inventory";
import { ScryptPasswordHasher } from "@/modules/auth/infrastructure/scrypt-password-hasher";
import { FakeImageStorage } from "@/shared/images/adapters";
import { assertLedgerConsistent } from "./helpers/ledger";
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
const ILLUSTRATION_COUNT = CATALOG_SEED.reduce((n, c) => n + c.products.filter((p) => p.illustration).length, 0);
/** The catalogue as v1.1.0 seeded it: no illustration as picture (D-038). */
const withoutIllustrations = (catalog: CatalogSeed): CatalogSeed =>
  catalog.map((c) => ({ ...c, products: c.products.map((p) => ({ ...p, illustration: undefined })) }));

const BASKET_KEY = `${LEGACY_BASKET.categorySlug}/${LEGACY_BASKET.name}`;
/** The catalogue and recipes as seeded before D-039: a waffle basket with two scoops. */
const withTwoScoopBasket = (catalog: CatalogSeed, recipes: RecipeSeed = RECIPE_SEED) => ({
  catalog: catalog.map((c) => ({ ...c, products: c.products.map((p) => (`${c.slug}/${p.name}` === BASKET_KEY ? { ...p, description: LEGACY_BASKET.description } : p)) })),
  recipes: { ...recipes, [BASKET_KEY]: LEGACY_BASKET_RECIPE },
});

let t: TestDatabase;
let images: FakeImageStorage;
let options: SeedOptions;
beforeEach(async () => {
  t = await createTestDatabase();
  images = new FakeImageStorage();
  options = { images, assets };
});
afterEach(() => t.close());

const EMPTY = { users: 0, settings: 0, sequence: 0, categories: 0, products: 0, supplies: 0, movements: 0, recipeItems: 0 };

/** Row counts of every table the seed writes. */
/** The basket's recipe as sorted "supply:quantity" lines. */
async function basketRecipe() {
  const rows = await t.db
    .select({ name: supplies.name, quantity: recipeItems.quantity })
    .from(recipeItems)
    .innerJoin(products, eq(products.id, recipeItems.productId))
    .innerJoin(supplies, eq(supplies.id, recipeItems.supplyId))
    .where(eq(products.name, LEGACY_BASKET.name));
  return rows.map((r) => `${r.name}:${r.quantity}`).sort();
}
const asLines = (lines: readonly (readonly [string, number])[]) => lines.map(([n, q]) => `${n}:${q}`).sort();

async function counts() {
  const [u, s, q, c, p, sup, mov, rec] = await Promise.all([
    t.db.$count(users),
    t.db.$count(settings),
    t.db.$count(invoiceSequence),
    t.db.$count(categories),
    t.db.$count(products),
    t.db.$count(supplies),
    t.db.$count(inventoryMovements),
    t.db.$count(recipeItems),
  ]);
  return { users: u, settings: s, sequence: q, categories: c, products: p, supplies: sup, movements: mov, recipeItems: rec };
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
      imagesUploaded: PHOTO_COUNT + ILLUSTRATION_COUNT,
      imagesFilled: 0,
      photosSharpened: 0,
      suppliesCreated: SUPPLY_SEED.length,
      initialMovements: SUPPLY_SEED.filter((s) => s.stock > 0).length,
      recipesCreated: PRODUCT_COUNT,
      shopInfoCreated: true,
      heroImageReplaced: false,
      shopInfoFilled: false,
      descriptionsFilled: 0,
      promotionsCreated: 2,
      basketUpgraded: false,
      productsRetired: 0,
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
      supplies: await t.db.select().from(supplies),
      movements: await t.db.select().from(inventoryMovements),
      recipes: await t.db.select().from(recipeItems),
      shopInfo: await t.db.select().from(shopInfo),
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
      imagesFilled: 0,
      photosSharpened: 0,
      suppliesCreated: 0,
      initialMovements: 0,
      recipesCreated: 0,
      shopInfoCreated: false,
      heroImageReplaced: false,
      shopInfoFilled: false,
      descriptionsFilled: 0,
      promotionsCreated: 0,
      basketUpgraded: false,
      productsRetired: 0,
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
        if (p.illustration) {
          expect(row.imageUrl).toBe(`${FakeImageStorage.BASE_URL}${seedIllustrationPathname(category.slug, p.name)}`);
          const stored = images.files.get(row.imageUrl!.slice(FakeImageStorage.BASE_URL.length))!;
          expect(stored.contentType).toBe("image/webp");
          expect(new TextDecoder().decode(stored.data.slice(8, 12))).toBe("WEBP");
        } else if (p.image) {
          expect(row.imageUrl).toBe(`${FakeImageStorage.BASE_URL}${seedImagePathname(category.slug, p.name)}`);
          const stored = images.files.get(row.imageUrl!.slice(FakeImageStorage.BASE_URL.length))!;
          expect(stored.contentType).toBe("image/webp");
          expect(new TextDecoder().decode(stored.data.slice(8, 12))).toBe("WEBP");
          expect((await sharp(stored.data).metadata()).width, p.name).toBe(1600); // D-039: never the 480 px variant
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

  it("on a catalogue seeded before the builder (v1.1.0), adds its bases, toppings, supplies and recipes and leaves the rest as edited (D-038)", async () => {
    const BUILDER_PRODUCTS = new Set([
      "conos/Cono triple",
      "vasos-y-copas/Vaso de helado",
      "vasos-y-copas/Copa de cristal",
      ...["Salsa de frutilla", "Barquillo", "Fresa picada", "Kiwi picado", "Frambuesa", "Crema con chocolate", "Cereza"].map((n) => `toppings/${n}`),
    ]);
    const NEW_SUPPLIES = new Set(["Barquillo", "Kiwi", "Frambuesa", "Cereza en almíbar"]);
    const v110 = withTwoScoopBasket(
      CATALOG_SEED.filter((c) => c.slug !== "vasos-y-copas").map((c) => ({ ...c, products: c.products.filter((p) => !BUILDER_PRODUCTS.has(`${c.slug}/${p.name}`)) })),
      Object.fromEntries(Object.entries(RECIPE_SEED).filter(([key]) => !BUILDER_PRODUCTS.has(key))),
    );
    await runSeed(t, config, hasher, { ...options, catalog: v110.catalog, inventory: { supplies: SUPPLY_SEED.filter((s) => !NEW_SUPPLIES.has(s.name)), recipes: v110.recipes } });
    expect((await counts()).products).toBe(PRODUCT_COUNT - BUILDER_PRODUCTS.size);
    // The administrator edits an existing base and an existing topping in the panel.
    await t.db.update(products).set({ priceCents: 260, version: 2 }).where(eq(products.name, "Canasta de waffle"));
    await t.db.update(products).set({ active: false, version: 2 }).where(eq(products.name, "Galleta"));
    const untouched = await t.db.select().from(products).orderBy(asc(products.id));

    const result = await runSeed(t, config, hasher, options); // pnpm seed:prod after the deploy
    expect(result).toMatchObject({
      categoriesCreated: 1,
      productsCreated: BUILDER_PRODUCTS.size,
      suppliesCreated: NEW_SUPPLIES.size,
      initialMovements: NEW_SUPPLIES.size,
      recipesCreated: BUILDER_PRODUCTS.size,
      usersCreated: [],
      shopInfoCreated: false,
    });
    expect(await counts()).toMatchObject({ categories: CATALOG_SEED.length, products: PRODUCT_COUNT, supplies: SUPPLY_SEED.length });
    // Every product that existed is as it was (prices, activation and versions edited in the panel included); only a
    // NULL picture may have received its illustration, with its updated_at moved. The basket, still with its seeded
    // description and recipe, became the three-scoop one (D-039): its edited price is kept, its version moves on.
    const after = await t.db.select().from(products).orderBy(asc(products.id));
    const strip = (p: (typeof after)[number]) => ({ ...p, imageUrl: null, updatedAt: 0, ...(p.name === LEGACY_BASKET.name ? { description: null, version: 0 } : {}) });
    expect(after.slice(0, untouched.length).map(strip)).toEqual(untouched.map(strip));
    expect(result.basketUpgraded).toBe(true);
    expect(after.find((p) => p.name === LEGACY_BASKET.name)).toMatchObject({ priceCents: 260, version: 3, description: BASKET_DESCRIPTION });
    after.slice(0, untouched.length).forEach((p, i) => {
      if (untouched[i].imageUrl !== null) expect(p.imageUrl, p.name).toBe(untouched[i].imageUrl);
    });
    const added = await t.db
      .select({ slug: categories.slug, name: products.name, version: products.version, active: products.active })
      .from(products)
      .innerJoin(categories, eq(categories.id, products.categoryId))
      .where(sql`${products.id} > ${untouched.at(-1)!.id}`);
    expect(added.map((p) => `${p.slug}/${p.name}`).sort()).toEqual([...BUILDER_PRODUCTS].sort());
    expect(added.every((p) => p.version === 1 && p.active)).toBe(true);
    await assertLedgerConsistent(t.db);
    // A further run changes nothing.
    expect(await runSeed(t, config, hasher, options)).toMatchObject({ productsCreated: 0, suppliesCreated: 0, recipesCreated: 0, basketUpgraded: false });
  });

  it("deactivates a retired «Fruta picada» left by an earlier seed, once, and never deletes it", async () => {
    await runSeed(t, config, hasher, options);
    const [toppings] = await t.db.select().from(categories).where(eq(categories.slug, "toppings"));
    await t.db.insert(products).values({ categoryId: toppings.id, name: "Fruta picada", priceCents: 75 });
    expect(await runSeed(t, config, hasher, options)).toMatchObject({ productsRetired: 1 });
    const [row] = await t.db.select().from(products).where(eq(products.name, "Fruta picada"));
    expect({ active: row.active, version: row.version }).toEqual({ active: false, version: 2 });
    expect(await runSeed(t, config, hasher, options)).toMatchObject({ productsRetired: 0 });
  });

  it("on a v1.1.0 catalogue, fills only the NULL pictures with their illustration, keeps a panel picture and the version (D-038)", async () => {
    await runSeed(t, config, hasher, { ...options, catalog: withoutIllustrations(CATALOG_SEED) });
    const panelPicture = `${FakeImageStorage.BASE_URL}catalog/uploads/subida-en-el-panel.webp`;
    await t.db.update(products).set({ imageUrl: panelPicture }).where(eq(products.name, "Mora"));
    const before = await t.db.select().from(products).orderBy(asc(products.id));
    expect(before.filter((p) => p.imageUrl === null)).toHaveLength(ILLUSTRATION_COUNT - 1); // the illustrated ones but Mora
    const uploadsBefore = images.files.size;

    const result = await runSeed(t, config, hasher, options);
    expect(result).toMatchObject({ productsCreated: 0, imagesUploaded: ILLUSTRATION_COUNT - 1, imagesFilled: ILLUSTRATION_COUNT - 1 });
    expect(images.files.size).toBe(uploadsBefore + ILLUSTRATION_COUNT - 1);

    const after = new Map((await t.db.select().from(products)).map((p) => [p.id, p]));
    for (const old of before) {
      const now = after.get(old.id)!;
      expect({ price: now.priceCents, version: now.version, active: now.active }, old.name).toEqual({ price: old.priceCents, version: old.version, active: old.active });
      if (old.imageUrl !== null) expect(now.imageUrl, old.name).toBe(old.imageUrl); // client photos and the panel's picture
    }
    expect(after.get(before.find((p) => p.name === "Mora")!.id)!.imageUrl).toBe(panelPicture);
    const cereza = before.find((p) => p.name === "Cereza")!;
    expect(after.get(cereza.id)!.imageUrl).toBe(`${FakeImageStorage.BASE_URL}${seedIllustrationPathname("toppings", "Cereza")}`);
    expect(after.get(cereza.id)!.updatedAt).toBeGreaterThan(cereza.updatedAt);

    // A second run has nothing left to fill and uploads nothing.
    const snapshot = await t.db.select().from(products).orderBy(asc(products.id));
    expect(await runSeed(t, config, hasher, options)).toMatchObject({ imagesUploaded: 0, imagesFilled: 0 });
    expect(await t.db.select().from(products).orderBy(asc(products.id))).toEqual(snapshot);
    expect(images.files.size).toBe(uploadsBefore + ILLUSTRATION_COUNT - 1);
  });

  it("swaps the seeded 480 px photos for the 1600 px ones, keeps a panel picture and the version, once (D-039)", async () => {
    await runSeed(t, config, hasher, options);
    // As a catalogue seeded before D-039: every photo at its old 480 px pathname.
    const photos = CATALOG_SEED.flatMap((c) => c.products.filter((p) => p.image).map((p) => ({ slug: c.slug, name: p.name })));
    for (const { slug, name } of photos) {
      const { url } = await images.put({ pathname: legacySeedImagePathname(slug, name), data: new Uint8Array([1]), contentType: "image/webp" });
      await t.db.update(products).set({ imageUrl: url }).where(eq(products.name, name));
    }
    const panelPicture = `${FakeImageStorage.BASE_URL}catalog/uploads/frisky-del-panel.webp`;
    await t.db.update(products).set({ imageUrl: panelPicture }).where(eq(products.name, "Copa Frisky"));
    const before = await t.db.select().from(products).orderBy(asc(products.id));

    const result = await runSeed(t, config, hasher, options);
    expect(result).toMatchObject({ photosSharpened: photos.length - 1, imagesUploaded: photos.length - 1, productsCreated: 0 });
    const after = new Map((await t.db.select().from(products)).map((p) => [p.id, p]));
    for (const old of before) {
      const now = after.get(old.id)!;
      expect({ price: now.priceCents, version: now.version, active: now.active }, old.name).toEqual({ price: old.priceCents, version: old.version, active: old.active });
      const photo = photos.find((p) => p.name === old.name);
      if (photo && old.name !== "Copa Frisky") {
        expect(now.imageUrl, old.name).toBe(`${FakeImageStorage.BASE_URL}${seedImagePathname(photo.slug, photo.name)}`);
        expect(now.updatedAt).toBeGreaterThan(old.updatedAt);
      } else {
        expect(now.imageUrl, old.name).toBe(old.imageUrl);
      }
    }
    expect(after.get(before.find((p) => p.name === "Copa Frisky")!.id)!.imageUrl).toBe(panelPicture);

    const snapshot = await t.db.select().from(products).orderBy(asc(products.id));
    expect(await runSeed(t, config, hasher, options)).toMatchObject({ photosSharpened: 0, imagesUploaded: 0 });
    expect(await t.db.select().from(products).orderBy(asc(products.id))).toEqual(snapshot);
  });

  it("a picture set in the panel between the upload and the transaction is not overwritten", async () => {
    await runSeed(t, config, hasher, { ...options, catalog: withoutIllustrations(CATALOG_SEED) });
    const panelPicture = `${FakeImageStorage.BASE_URL}catalog/uploads/carrera.webp`;
    const put = images.put.bind(images);
    let raced = false;
    images.put = async (file) => {
      const stored = await put(file);
      if (!raced && file.pathname === seedIllustrationPathname("sabores", "Coco")) {
        raced = true; // the administrator saves a picture while the seed is uploading
        await t.db.update(products).set({ imageUrl: panelPicture }).where(eq(products.name, "Coco"));
      }
      return stored;
    };
    const result = await runSeed(t, config, hasher, options);
    expect(raced).toBe(true);
    expect(result.imagesFilled).toBe(ILLUSTRATION_COUNT - 1);
    const [coco] = await t.db.select({ imageUrl: products.imageUrl }).from(products).where(eq(products.name, "Coco"));
    expect(coco.imageUrl).toBe(panelPicture);
  });

  it("a failure in the middle of the transaction rolls everything back, users and settings included", async () => {
    const broken: CatalogSeed = [
      ...CATALOG_SEED,
      { slug: "rota", name: "Rota", sortOrder: 99, products: [{ name: "Precio inválido", priceCents: -1 }] },
    ];
    await expect(runSeed(t, config, hasher, { ...options, catalog: broken })).rejects.toThrow();
    expect(await counts()).toEqual(EMPTY);
    // A clean run afterwards still works.
    await runSeed(t, config, hasher, options);
    expect((await counts()).products).toBe(PRODUCT_COUNT);
  });

  it("an image upload failure stops the seed before any database write", async () => {
    images.failWith = new Error("blob unavailable");
    await expect(runSeed(t, config, hasher, options)).rejects.toThrow("blob unavailable");
    expect(await counts()).toEqual(EMPTY);
  });

  it("names the missing picture when the manifest is out of date", async () => {
    const stale: CatalogSeed = [{ slug: "x", name: "X", sortOrder: 1, products: [{ name: "Y", priceCents: 1, image: "products/no-existe/a" }] }];
    await expect(runSeed(t, config, hasher, { ...options, catalog: stale })).rejects.toThrow(/products\/no-existe\/a.*prepare-images/);
  });
});

describe("seed: supplies and recipes (R9, D-024)", () => {
  it("creates every supply with its opening stock as one INITIAL movement, and the ledger reconciles", async () => {
    await runSeed(t, config, hasher, options);
    const rows = await t.db.select().from(supplies);
    expect(rows).toHaveLength(SUPPLY_SEED.length);
    for (const seed of SUPPLY_SEED) {
      expect(rows.find((r) => r.name === seed.name), seed.name).toMatchObject({ unit: seed.unit, stockQty: seed.stock, minStock: seed.minStock, lastMovementSeq: 1, version: 1, active: true });
    }
    const movements = await t.db.select().from(inventoryMovements);
    expect(movements.every((m) => m.type === "INITIAL" && m.direction === 1 && m.supplySeq === 1 && m.userId === null)).toBe(true);
    await assertLedgerConsistent(t.db);
  });

  it("gives each of the 37 products its recipe, at version 1 because they were created in the same run", async () => {
    await runSeed(t, config, hasher, options);
    const rows = await t.db
      .select({ slug: categories.slug, product: products.name, version: products.version, supply: supplies.name, quantity: recipeItems.quantity })
      .from(recipeItems)
      .innerJoin(products, eq(products.id, recipeItems.productId))
      .innerJoin(categories, eq(categories.id, products.categoryId))
      .innerJoin(supplies, eq(supplies.id, recipeItems.supplyId));
    const byKey = new Map<string, [string, number][]>();
    for (const r of rows) byKey.set(`${r.slug}/${r.product}`, [...(byKey.get(`${r.slug}/${r.product}`) ?? []), [r.supply, r.quantity]]);
    expect(byKey.size).toBe(PRODUCT_COUNT);
    for (const [key, lines] of Object.entries(RECIPE_SEED)) {
      expect(new Set(byKey.get(key)!.map(([n, q]) => `${n}:${q}`)), key).toEqual(new Set(lines.map(([n, q]) => `${n}:${q}`)));
    }
    expect(rows.every((r) => r.version === 1)).toBe(true);
  });

  it("a re-run keeps stock, minimums and recipes edited in the panel", async () => {
    await runSeed(t, config, hasher, options);
    const [copa] = await t.db.select().from(products).where(eq(products.name, "Copa Mix"));
    await t.db.update(supplies).set({ minStock: 7 }).where(eq(supplies.name, "Hielo"));
    await t.db.delete(recipeItems).where(eq(recipeItems.productId, copa.id));
    await t.db.insert(recipeItems).values({ productId: copa.id, supplyId: (await t.db.select().from(supplies).where(eq(supplies.name, "Banano")))[0].id, quantity: 3 });
    const before = { supplies: await t.db.select().from(supplies), movements: await t.db.select().from(inventoryMovements), recipes: await t.db.select().from(recipeItems) };

    const second = await runSeed(t, config, hasher, options);
    expect(second).toMatchObject({ suppliesCreated: 0, initialMovements: 0, recipesCreated: 0 });
    expect({ supplies: await t.db.select().from(supplies), movements: await t.db.select().from(inventoryMovements), recipes: await t.db.select().from(recipeItems) }).toEqual(before);
  });

  it("an existing product without a recipe (phase 2 database) gets the demo one and its version is bumped", async () => {
    await runSeed(t, config, hasher, { ...options, inventory: { supplies: [], recipes: {} } });
    expect(await t.db.$count(recipeItems)).toBe(0);
    const third = await runSeed(t, config, hasher, options);
    expect(third).toMatchObject({ suppliesCreated: SUPPLY_SEED.length, recipesCreated: PRODUCT_COUNT });
    expect((await t.db.select({ version: products.version }).from(products)).every((p) => p.version === 2)).toBe(true);
    await assertLedgerConsistent(t.db);
  });

  it("a seeded two-scoop basket becomes the three-scoop one: description, third scoop and version, price kept; once (D-039)", async () => {
    const old = withTwoScoopBasket(CATALOG_SEED);
    await runSeed(t, config, hasher, { ...options, catalog: old.catalog, inventory: { supplies: SUPPLY_SEED, recipes: old.recipes } });
    const [before] = await t.db.select().from(products).where(eq(products.name, LEGACY_BASKET.name));
    expect(before).toMatchObject({ description: LEGACY_BASKET.description, version: 1 });
    expect(await basketRecipe()).toEqual(asLines(LEGACY_BASKET_RECIPE));

    const result = await runSeed(t, config, hasher, options);
    expect(result).toMatchObject({ basketUpgraded: true, productsCreated: 0, recipesCreated: 0 });
    const [after] = await t.db.select().from(products).where(eq(products.name, LEGACY_BASKET.name));
    expect(after).toMatchObject({ description: BASKET_DESCRIPTION, version: 2, priceCents: before.priceCents, active: true });
    expect(after.updatedAt).toBeGreaterThan(before.updatedAt);
    expect(await basketRecipe()).toEqual(asLines(RECIPE_SEED[BASKET_KEY]));

    const snapshot = await t.db.select().from(products).orderBy(asc(products.id));
    expect(await runSeed(t, config, hasher, options)).toMatchObject({ basketUpgraded: false });
    expect(await t.db.select().from(products).orderBy(asc(products.id))).toEqual(snapshot);
  });

  it.each([
    ["its description was edited in the panel", "description"],
    ["its recipe was edited in the panel", "recipe"],
  ] as const)("the basket is left as it is when %s", async (_label, edited) => {
    const old = withTwoScoopBasket(CATALOG_SEED);
    await runSeed(t, config, hasher, { ...options, catalog: old.catalog, inventory: { supplies: SUPPLY_SEED, recipes: old.recipes } });
    const [basket] = await t.db.select().from(products).where(eq(products.name, LEGACY_BASKET.name));
    if (edited === "description") {
      await t.db.update(products).set({ description: "Canasta de la casa.", version: 2 }).where(eq(products.id, basket.id));
    } else {
      await t.db.update(recipeItems).set({ quantity: 90 }).where(eq(recipeItems.productId, basket.id));
      await t.db.update(products).set({ version: 2 }).where(eq(products.id, basket.id));
    }
    const [before] = await t.db.select().from(products).where(eq(products.id, basket.id));
    const recipe = await basketRecipe();

    expect(await runSeed(t, config, hasher, options)).toMatchObject({ basketUpgraded: false });
    expect((await t.db.select().from(products).where(eq(products.id, basket.id)))[0]).toEqual(before);
    expect(await basketRecipe()).toEqual(recipe);
  });

  it("a recipe naming an unknown supply rolls back the whole seed, catalogue and users included", async () => {
    const recipes = { ...RECIPE_SEED, "copas/Copa Mix": [["Insumo inexistente", 5]] as const };
    await expect(runSeed(t, config, hasher, { ...options, inventory: { supplies: SUPPLY_SEED, recipes } })).rejects.toThrow(/Copa Mix.*Insumo inexistente/);
    expect(await counts()).toEqual(EMPTY);
  });

  it("an invalid supply (negative minimum) rolls everything back, no INITIAL movement left behind", async () => {
    const broken = [...SUPPLY_SEED, { name: "Roto", unit: "g" as const, stock: 10, minStock: -1 }];
    await expect(runSeed(t, config, hasher, { ...options, inventory: { supplies: broken, recipes: RECIPE_SEED } })).rejects.toThrow();
    expect(await counts()).toEqual(EMPTY);
  });
});
