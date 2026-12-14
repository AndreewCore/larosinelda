import type { UpdateDailyInput, UpdateShopInfoInput } from "@/modules/site/application/site.dto";
import { resolveBuilderMenu, type BuilderCatalogRow, type BuilderMenu } from "@/modules/site/domain/ice-cream-builder";
import { groupMenu, pickFeatured, type FeaturedProduct, type MenuSection } from "@/modules/site/domain/menu";
import type { ShopInfo, ShopInfoFields, SiteVideo } from "@/modules/site/domain/shop-info";
import type { PublicPromotion } from "@/modules/promotions/domain/promotion";
import type { Product } from "@/modules/catalog/application/ports";
import type { DbExecutor, Tx } from "@/shared/db/client";
import type { UnitOfWork } from "@/shared/db/uow";
import { ConflictError, NotFoundError, ValidationError } from "@/shared/errors";
import { storeUploadedImage, type ImageStorage } from "@/shared/images/image-storage";

export interface ShopInfoRepository {
  get(): Promise<ShopInfo | null>;
  /** The home page's presentation video, or null unless all its files are set. */
  getVideo(): Promise<SiteVideo | null>;
  /** The «Helado del día» columns (D-045). */
  getDaily(): Promise<DailySetting>;
  /** Writes only the «Helado del día» columns; returns rows updated (0 or 1). */
  setDaily(daily: DailySetting, userId: number): Promise<number>;
  /** Replaces the row if `updated_at` is still `expectedUpdatedAt`; returns rows updated (0 or 1). */
  update(fields: ShopInfoFields, expectedUpdatedAt: number, userId: number): Promise<number>;
}

/** What the panel stores for the «Helado del día» (D-045). */
export type DailySetting = { productId: number | null; note: string | null };

/** The «Helado del día» as the home page shows it: the product on sale plus the admin's note. */
export type DailyPick = FeaturedProduct & { note: string | null };

/** Categories the «Helado del día» is picked from (by name, as the catalogue lists them). */
export const DAILY_CATEGORIES = ["Sabores", "Copas"];

export type SiteServiceDeps = {
  db: DbExecutor;
  uow: UnitOfWork;
  repository: (executor: DbExecutor) => ShopInfoRepository;
  images: ImageStorage;
  /** Active products of active categories, in catalogue order (the POS list). */
  sellableProducts: () => Promise<Product[]>;
  livePromotions: () => Promise<PublicPromotion[]>;
  /** Sellable products with their category slug, for the ice cream builder (D-038). */
  builderCatalog: () => Promise<BuilderCatalogRow[]>;
  newId?: () => string;
};

/** Everything the public page shows, read fresh from the database on every request. */
export type PublicSite = {
  shop: ShopInfo;
  menu: MenuSection[];
  promotions: PublicPromotion[];
  /** The hero's product, or null when none is chosen or it is no longer on sale. */
  featured: FeaturedProduct | null;
  /** Presentation video from the client's zip (D-037), or null to leave the section out. */
  video: SiteVideo | null;
  /** «Helado del día» (D-045), or null when none is chosen or it is no longer on sale. */
  daily: DailyPick | null;
};

/** The promotional site (M8): the shop's public information and the read model of the public page. */
export class SiteService {
  constructor(private readonly deps: SiteServiceDeps) {}

  /** Current shop information; NotFoundError if the seed never created the row. */
  async getShopInfo(): Promise<ShopInfo> {
    const info = await this.deps.repository(this.deps.db).get();
    if (!info) throw notInitialised();
    return info;
  }

  /** The public page's data: shop, menu, live promotions and the video, read in parallel. */
  async publicSite(): Promise<PublicSite> {
    const repo = this.deps.repository(this.deps.db);
    const [shop, products, promotions, video, daily] = await Promise.all([
      this.getShopInfo(),
      this.deps.sellableProducts(),
      this.deps.livePromotions(),
      repo.getVideo(),
      repo.getDaily(),
    ]);
    const dailyProduct = pickFeatured(products, daily.productId);
    return {
      shop,
      menu: groupMenu(products),
      promotions,
      featured: pickFeatured(products, shop.featuredProductId),
      video,
      daily: dailyProduct ? { ...dailyProduct, note: daily.note } : null,
    };
  }

  /**
   * The ice cream builder's options with today's prices (D-038), or null when
   * no base or flavour is on sale. Read fresh on every request, like the menu.
   */
  async builderMenu(): Promise<BuilderMenu | null> {
    return resolveBuilderMenu(await this.deps.builderCatalog());
  }

  /** Saves the whole form in one unit of work; SHOP_INFO_CHANGED if someone saved meanwhile. */
  async updateShopInfo(input: UpdateShopInfoInput, userId: number): Promise<ShopInfo> {
    const { expectedUpdatedAt, ...fields } = input;
    if (fields.heroImageUrl !== null && !this.deps.images.owns(fields.heroImageUrl)) {
      throw new ValidationError([{ path: "heroImageUrl", message: "La imagen debe subirse desde el panel." }]);
    }
    // Only a product the site can show: an inactive one would leave the hero without its label.
    if (fields.featuredProductId !== null && !(await this.deps.sellableProducts()).some((p) => p.id === fields.featuredProductId)) {
      throw new ValidationError([{ path: "featuredProductId", message: "Elige un producto activo de la carta." }]);
    }
    return this.deps.uow.write(async (tx: Tx) => {
      const repo = this.deps.repository(tx);
      const current = await repo.get();
      if (!current) throw notInitialised();
      if (current.updatedAt !== expectedUpdatedAt || (await repo.update(fields, expectedUpdatedAt, userId)) !== 1) throw changed();
      return (await repo.get())!;
    });
  }

  /** The panel's «Helado del día» form: what is stored and the flavours and copas on sale to choose from. */
  async dailyForm(): Promise<{ daily: DailySetting; options: { id: number; name: string; categoryName: string }[] }> {
    const [daily, products] = await Promise.all([this.deps.repository(this.deps.db).getDaily(), this.deps.sellableProducts()]);
    const options = products.filter((p) => DAILY_CATEGORIES.includes(p.categoryName)).map(({ id, name, categoryName }) => ({ id, name, categoryName }));
    return { daily, options };
  }

  /** Sets or clears the «Helado del día» (D-045). Only a flavour or copa on sale: anything else would leave the card empty. */
  async setDaily(input: UpdateDailyInput, userId: number): Promise<DailySetting> {
    if (input.productId !== null) {
      const product = (await this.deps.sellableProducts()).find((p) => p.id === input.productId);
      if (!product || !DAILY_CATEGORIES.includes(product.categoryName)) {
        throw new ValidationError([{ path: "productId", message: "Elige un sabor o una copa activa de la carta." }]);
      }
    }
    // Clearing the product clears its note too, so a stale note never comes back with the next pick.
    const daily = { productId: input.productId, note: input.productId === null ? null : input.note };
    if ((await this.deps.repository(this.deps.db).setDaily(daily, userId)) !== 1) throw notInitialised();
    return daily;
  }

  /** Stores a picture for the site or a promotion; nothing touches the database until the form is saved. */
  uploadImage(data: Uint8Array): Promise<{ url: string }> {
    return storeUploadedImage(this.deps.images, data, "site/uploads", this.deps.newId);
  }
}

const notInitialised = () => new NotFoundError("La información del local no existe todavía: ejecuta el seed.");
const changed = () =>
  new ConflictError("SHOP_INFO_CHANGED", "Otra persona cambió la información del local. Recarga la página y vuelve a intentarlo.");
