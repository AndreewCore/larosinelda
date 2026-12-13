import { and, eq, sql } from "drizzle-orm";
import { shopInfo } from "@/db/schema";
import { DB_NOW_MS } from "@/db/schema/_columns";
import type { ShopInfoRepository } from "@/modules/site/application/site-service";
import type { ShopInfo, ShopInfoFields } from "@/modules/site/domain/shop-info";
import type { DbExecutor } from "@/shared/db/client";

const columns = {
  name: shopInfo.name,
  tagline: shopInfo.tagline,
  about: shopInfo.about,
  address: shopInfo.address,
  city: shopInfo.city,
  phone: shopInfo.phone,
  whatsapp: shopInfo.whatsapp,
  email: shopInfo.email,
  openingHours: shopInfo.openingHours,
  instagramUrl: shopInfo.instagramUrl,
  facebookUrl: shopInfo.facebookUrl,
  tiktokUrl: shopInfo.tiktokUrl,
  heroImageUrl: shopInfo.heroImageUrl,
  featuredProductId: shopInfo.featuredProductId,
  updatedAt: shopInfo.updatedAt,
};

/** The single shop_info row (`id = 1`) through Drizzle. */
export class DrizzleShopInfoRepository implements ShopInfoRepository {
  constructor(private readonly db: DbExecutor) {}

  async get(): Promise<ShopInfo | null> {
    const [row] = await this.db.select(columns).from(shopInfo).where(eq(shopInfo.id, 1)).limit(1);
    return row ?? null;
  }

  async update(fields: ShopInfoFields, expectedUpdatedAt: number, userId: number): Promise<number> {
    // updated_at is the concurrency token: it must move even if two saves land in the same millisecond.
    const result = await this.db
      .update(shopInfo)
      .set({ ...fields, updatedBy: userId, updatedAt: sql`MAX(${DB_NOW_MS}, ${shopInfo.updatedAt} + 1)` })
      .where(and(eq(shopInfo.id, 1), eq(shopInfo.updatedAt, expectedUpdatedAt)))
      .run();
    return result.rowsAffected;
  }
}
