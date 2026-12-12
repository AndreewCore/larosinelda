/**
 * Promotions of the public site (M8). Pure: no framework, ORM or validation library.
 * The window is stored as epoch ms; the panel edits it as Ecuador days, both inclusive.
 */
import { shopDayOf, shopDayWindow } from "@/modules/dashboard/domain/metrics";

export const PROMOTION_TITLE_MAX = 80;
export const PROMOTION_DESCRIPTION_MAX = 300;

export type Promotion = {
  id: number;
  title: string;
  description: string | null;
  imageUrl: string | null;
  /** First instant it shows (inclusive); null = no start limit. */
  startsAt: number | null;
  /** Last instant it shows (inclusive); null = no end limit. */
  endsAt: number | null;
  active: boolean;
  sortOrder: number;
  updatedAt: number;
};

/** What the public site needs of a promotion. */
export type PublicPromotion = Pick<Promotion, "id" | "title" | "description" | "imageUrl" | "endsAt">;

export type PromotionStatus = "LIVE" | "SCHEDULED" | "ENDED" | "INACTIVE";

/** Whether the site shows the promotion at `nowMs`: active and inside its window. Mirrors the SQL filter. */
export function promotionStatus(p: Pick<Promotion, "active" | "startsAt" | "endsAt">, nowMs: number): PromotionStatus {
  if (!p.active) return "INACTIVE";
  if (p.startsAt !== null && nowMs < p.startsAt) return "SCHEDULED";
  if (p.endsAt !== null && nowMs > p.endsAt) return "ENDED";
  return "LIVE";
}

/** Start of the Ecuador day `day` (`yyyy-mm-dd`), or null for no limit. */
export function windowStartMs(day: string | null): number | null {
  return day === null ? null : shopDayWindow(day).fromMs;
}

/** Last millisecond of the Ecuador day `day`, so the end day is included; null for no limit. */
export function windowEndMs(day: string | null): number | null {
  return day === null ? null : shopDayWindow(day).toMs - 1;
}

/** Ecuador day of a stored bound, for the panel's date inputs. */
export function boundToDay(ms: number | null): string | null {
  return ms === null ? null : shopDayOf(ms);
}
