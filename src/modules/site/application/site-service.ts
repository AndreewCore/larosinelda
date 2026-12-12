import type { UpdateShopInfoInput } from "@/modules/site/application/site.dto";
import { groupMenu, type MenuSection } from "@/modules/site/domain/menu";
import type { ShopInfo, ShopInfoFields } from "@/modules/site/domain/shop-info";
import type { PublicPromotion } from "@/modules/promotions/domain/promotion";
import type { Product } from "@/modules/catalog/application/ports";
import type { DbExecutor, Tx } from "@/shared/db/client";
import type { UnitOfWork } from "@/shared/db/uow";
import { ConflictError, NotFoundError, ValidationError } from "@/shared/errors";
import { storeUploadedImage, type ImageStorage } from "@/shared/images/image-storage";

export interface ShopInfoRepository {
  get(): Promise<ShopInfo | null>;
  /** Replaces the row if `updated_at` is still `expectedUpdatedAt`; returns rows updated (0 or 1). */
  update(fields: ShopInfoFields, expectedUpdatedAt: number, userId: number): Promise<number>;
}

export type SiteServiceDeps = {
  db: DbExecutor;
  uow: UnitOfWork;
  repository: (executor: DbExecutor) => ShopInfoRepository;
  images: ImageStorage;
  /** Active products of active categories, in catalogue order (the POS list). */
  sellableProducts: () => Promise<Product[]>;
  livePromotions: () => Promise<PublicPromotion[]>;
  newId?: () => string;
};

/** Everything the public page shows, read fresh from the database on every request. */
export type PublicSite = { shop: ShopInfo; menu: MenuSection[]; promotions: PublicPromotion[] };

/** The promotional site (M8): the shop's public information and the read model of the public page. */
export class SiteService {
  constructor(private readonly deps: SiteServiceDeps) {}

  /** Current shop information; NotFoundError if the seed never created the row. */
  async getShopInfo(): Promise<ShopInfo> {
    const info = await this.deps.repository(this.deps.db).get();
    if (!info) throw notInitialised();
    return info;
  }

  /** The public page's data: shop, menu and live promotions, read in parallel. */
  async publicSite(): Promise<PublicSite> {
    const [shop, products, promotions] = await Promise.all([this.getShopInfo(), this.deps.sellableProducts(), this.deps.livePromotions()]);
    return { shop, menu: groupMenu(products), promotions };
  }

  /** Saves the whole form in one unit of work; SHOP_INFO_CHANGED if someone saved meanwhile. */
  async updateShopInfo(input: UpdateShopInfoInput, userId: number): Promise<ShopInfo> {
    const { expectedUpdatedAt, ...fields } = input;
    if (fields.heroImageUrl !== null && !this.deps.images.owns(fields.heroImageUrl)) {
      throw new ValidationError([{ path: "heroImageUrl", message: "La imagen debe subirse desde el panel." }]);
    }
    return this.deps.uow.write(async (tx: Tx) => {
      const repo = this.deps.repository(tx);
      const current = await repo.get();
      if (!current) throw notInitialised();
      if (current.updatedAt !== expectedUpdatedAt || (await repo.update(fields, expectedUpdatedAt, userId)) !== 1) throw changed();
      return (await repo.get())!;
    });
  }

  /** Stores a picture for the site or a promotion; nothing touches the database until the form is saved. */
  uploadImage(data: Uint8Array): Promise<{ url: string }> {
    return storeUploadedImage(this.deps.images, data, "site/uploads", this.deps.newId);
  }
}

const notInitialised = () => new NotFoundError("La información del local no existe todavía: ejecuta el seed.");
const changed = () =>
  new ConflictError("SHOP_INFO_CHANGED", "Otra persona cambió la información del local. Recarga la página y vuelve a intentarlo.");
