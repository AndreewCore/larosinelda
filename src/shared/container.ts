import { AuthService, type AuthServiceDeps } from "@/modules/auth/application/auth-service";
import type { Clock } from "@/modules/auth/application/ports";
import { UsersService, type UsersServiceDeps } from "@/modules/auth/application/users-service";
import { cryptoTemporaryPassword } from "@/modules/auth/infrastructure/crypto-temporary-password";
import {
  DrizzleLoginAttemptStore,
  DrizzleSessionRepository,
  DrizzleUserAdminRepository,
  DrizzleUserRepository,
} from "@/modules/auth/infrastructure/drizzle-auth-repositories";
import { HmacAttemptKeyer } from "@/modules/auth/infrastructure/hmac-attempt-keyer";
import { ScryptPasswordHasher } from "@/modules/auth/infrastructure/scrypt-password-hasher";
import { sessionTokens } from "@/modules/auth/infrastructure/session-tokens";
import { BillingService, type BillingServiceDeps } from "@/modules/billing/application/billing-service";
import { DrizzleInvoiceRepository } from "@/modules/billing/infrastructure/drizzle-invoice-repository";
import { DashboardService } from "@/modules/dashboard/application/dashboard-service";
import { interleave } from "@/modules/dashboard/domain/charts";
import { DrizzleDashboardRepository } from "@/modules/dashboard/infrastructure/drizzle-dashboard-repository";
import { CatalogService } from "@/modules/catalog/application/catalog-service";
import { DrizzleCatalogRepository } from "@/modules/catalog/infrastructure/drizzle-catalog-repository";
import { InventoryService } from "@/modules/inventory/application/inventory-service";
import { CheckoutService, type CheckoutServiceDeps } from "@/modules/sales/application/checkout-service";
import { DrizzleCheckoutStore } from "@/modules/sales/infrastructure/drizzle-checkout-store";
import { DrizzleInventoryLedger } from "@/modules/inventory/infrastructure/drizzle-inventory-ledger";
import { DrizzleInventoryRepository } from "@/modules/inventory/infrastructure/drizzle-inventory-repository";
import { PromotionsService } from "@/modules/promotions/application/promotions-service";
import { DrizzlePromotionRepository } from "@/modules/promotions/infrastructure/drizzle-promotion-repository";
import { SiteService } from "@/modules/site/application/site-service";
import { listBuilderCatalog } from "@/modules/site/infrastructure/drizzle-builder-catalog";
import { DrizzleShopInfoRepository } from "@/modules/site/infrastructure/drizzle-shop-info-repository";
import { SettingsService } from "@/modules/settings/application/settings-service";
import { DrizzleSettingsRepository } from "@/modules/settings/infrastructure/drizzle-settings-repository";
import { KitchenService } from "@/modules/kitchen/application/kitchen-service";
import { DrizzleKitchenRepository } from "@/modules/kitchen/infrastructure/drizzle-kitchen-repository";
import { resolveAuthSecret } from "@/shared/auth/auth-secret";
import { getDatabase, type Database } from "@/shared/db/client";
import { UnitOfWork } from "@/shared/db/uow";
import { createImageStorage } from "@/shared/images/config";
import type { ImageStorage } from "@/shared/images/image-storage";

export const systemClock: Clock = { now: () => Date.now() };

/** Adapters that are not tied to the database; tests swap them (e.g. FakeImageStorage). */
export type ContainerAdapters = {
  images?: ImageStorage;
  checkoutHooks?: Partial<Pick<CheckoutServiceDeps, "onStep" | "clock">>;
  billingHooks?: Partial<Pick<BillingServiceDeps, "onStep">>;
  usersHooks?: Partial<Pick<UsersServiceDeps, "temporaryPassword">>;
};

/** Manual dependency injection: wires use cases to their adapters. Tests pass overrides. */
export function createContainer(
  database: Database,
  overrides: Partial<AuthServiceDeps> = {},
  adapters: ContainerAdapters = {},
) {
  const { db } = database;
  const uow = new UnitOfWork(db);
  const images = adapters.images ?? createImageStorage(process.env);
  const checkoutHooks = adapters.checkoutHooks ?? {};
  const inventory = new InventoryService({
    db,
    uow,
    repository: (executor) => new DrizzleInventoryRepository(executor),
    ledger: (tx) => new DrizzleInventoryLedger(tx),
    catalog: (executor) => new DrizzleCatalogRepository(executor),
  });
  const checkout = new CheckoutService({
    db,
    uow,
    store: (executor) => new DrizzleCheckoutStore(executor),
    inventory: (executor) => new DrizzleInventoryRepository(executor),
    ledger: (tx) => new DrizzleInventoryLedger(tx),
    clock: systemClock,
    ...checkoutHooks,
  });
  const catalog = new CatalogService({ db, uow, images, repository: (executor) => new DrizzleCatalogRepository(executor) });
  // One hasher and clock for login and user management, so a test's overrides reach both.
  const hasher = overrides.hasher ?? new ScryptPasswordHasher();
  const clock = overrides.clock ?? systemClock;
  const promotions = new PromotionsService({ db, uow, images, repository: (executor) => new DrizzlePromotionRepository(executor) });
  return {
    db,
    uow,
    images,
    catalog,
    promotions,
    site: new SiteService({
      db,
      uow,
      images,
      repository: (executor) => new DrizzleShopInfoRepository(executor),
      sellableProducts: () => catalog.listProducts("sellable"),
      livePromotions: () => promotions.listLive(),
      builderCatalog: () => listBuilderCatalog(db),
    }),
    inventory,
    checkout,
    dashboard: new DashboardService({
      db,
      repository: (executor) => new DrizzleDashboardRepository(executor),
      lowStock: () => inventory.lowStock(),
      recover: (operationId) => checkout.recover(operationId),
      findOperation: (operationId) => new DrizzleCheckoutStore(db).findOperation(operationId),
      // Flavours and copas alternated, so the demonstration ranking is not all copas (they come first in the catalogue).
      demoProductNames: async () => {
        const sellable = await catalog.listProducts("sellable");
        const names = (category: string) => sellable.filter((p) => p.categoryName === category).map((p) => p.name);
        return interleave(names("Sabores"), names("Copas"));
      },
    }),
    kitchen: new KitchenService({ db, repository: (executor) => new DrizzleKitchenRepository(executor) }),
    billing: new BillingService({
      db,
      uow,
      repository: (executor) => new DrizzleInvoiceRepository(executor),
      ledger: (tx) => new DrizzleInventoryLedger(tx),
      ...adapters.billingHooks,
    }),
    settings: new SettingsService({ db, uow, repository: (executor) => new DrizzleSettingsRepository(executor) }),
    auth: new AuthService({
      users: new DrizzleUserRepository(db),
      sessions: new DrizzleSessionRepository(db),
      hasher,
      tokens: sessionTokens,
      clock,
      attempts: new DrizzleLoginAttemptStore(db),
      keyer: overrides.keyer ?? new HmacAttemptKeyer(resolveAuthSecret(process.env)),
      ...overrides,
    }),
    users: new UsersService({
      db,
      uow,
      repository: (executor) => new DrizzleUserAdminRepository(executor),
      sessions: (executor) => new DrizzleSessionRepository(executor),
      hasher,
      tokens: sessionTokens,
      clock,
      temporaryPassword: cryptoTemporaryPassword,
      ...adapters.usersHooks,
    }),
  };
}

export type Container = ReturnType<typeof createContainer>;

let container: Container | undefined;

/** Process-wide container over the environment database, built on first use. */
export function getContainer(): Container {
  container ??= createContainer(getDatabase());
  return container;
}
