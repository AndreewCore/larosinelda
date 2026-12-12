import { and, asc, desc, eq, sql } from "drizzle-orm";
import { promotions } from "@/db/schema";
import { DB_NOW_MS } from "@/db/schema/_columns";
import type { PromotionFields, PromotionRepository } from "@/modules/promotions/application/ports";
import type { Promotion, PublicPromotion } from "@/modules/promotions/domain/promotion";
import type { DbExecutor } from "@/shared/db/client";

const columns = {
  id: promotions.id,
  title: promotions.title,
  description: promotions.description,
  imageUrl: promotions.imageUrl,
  startsAt: promotions.startsAt,
  endsAt: promotions.endsAt,
  active: promotions.active,
  sortOrder: promotions.sortOrder,
  updatedAt: promotions.updatedAt,
};

/** Promotions through Drizzle. The live filter uses the database clock, never the instance's. */
export class DrizzlePromotionRepository implements PromotionRepository {
  constructor(private readonly db: DbExecutor) {}

  list(): Promise<Promotion[]> {
    return this.db.select(columns).from(promotions).orderBy(asc(promotions.sortOrder), desc(promotions.id));
  }

  async find(id: number): Promise<Promotion | null> {
    const [row] = await this.db.select(columns).from(promotions).where(eq(promotions.id, id)).limit(1);
    return row ?? null;
  }

  async insert(data: PromotionFields): Promise<number> {
    const [row] = await this.db.insert(promotions).values(data).returning({ id: promotions.id });
    return row.id;
  }

  async update(id: number, expectedUpdatedAt: number, changes: Partial<PromotionFields>): Promise<number> {
    // updated_at is the concurrency token: it must move even if two saves land in the same millisecond.
    const result = await this.db
      .update(promotions)
      .set({ ...changes, updatedAt: sql`MAX(${DB_NOW_MS}, ${promotions.updatedAt} + 1)` })
      .where(and(eq(promotions.id, id), eq(promotions.updatedAt, expectedUpdatedAt)))
      .run();
    return result.rowsAffected;
  }

  listLive(): Promise<PublicPromotion[]> {
    return this.db
      .select({ id: promotions.id, title: promotions.title, description: promotions.description, imageUrl: promotions.imageUrl, endsAt: promotions.endsAt })
      .from(promotions)
      .where(
        and(
          eq(promotions.active, true),
          sql`(${promotions.startsAt} IS NULL OR ${promotions.startsAt} <= ${DB_NOW_MS})`,
          sql`(${promotions.endsAt} IS NULL OR ${promotions.endsAt} >= ${DB_NOW_MS})`,
        ),
      )
      .orderBy(asc(promotions.sortOrder), desc(promotions.id));
  }

  async now(): Promise<number> {
    const [row] = await this.db.all<{ now: number }>(sql`SELECT ${DB_NOW_MS} AS now`);
    return row.now;
  }
}
