import type { Promotion, PublicPromotion } from "@/modules/promotions/domain/promotion";

export type PromotionFields = Omit<Promotion, "id" | "updatedAt">;

/** Promotion persistence. Bound to the database for reads or to a transaction for writes. */
export interface PromotionRepository {
  /** Every promotion for the panel: sort order, then newest first. */
  list(): Promise<Promotion[]>;
  find(id: number): Promise<Promotion | null>;
  insert(data: PromotionFields): Promise<number>;
  /** Applies `changes` if `updated_at` is still `expectedUpdatedAt`; returns rows updated (0 or 1). */
  update(id: number, expectedUpdatedAt: number, changes: Partial<PromotionFields>): Promise<number>;
  /** Active promotions whose window contains the database clock's now, in site order. */
  listLive(): Promise<PublicPromotion[]>;
  /** The database clock (epoch ms), the same one the window filter uses. */
  now(): Promise<number>;
}
