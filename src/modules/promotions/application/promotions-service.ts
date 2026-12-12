import type { CreatePromotionInput, UpdatePromotionInput } from "@/modules/promotions/application/promotions.dto";
import type { PromotionFields, PromotionRepository } from "@/modules/promotions/application/ports";
import { windowEndMs, windowStartMs, type Promotion, type PublicPromotion } from "@/modules/promotions/domain/promotion";
import type { DbExecutor, Tx } from "@/shared/db/client";
import type { UnitOfWork } from "@/shared/db/uow";
import { ConflictError, NotFoundError, ValidationError } from "@/shared/errors";
import type { ImageStorage } from "@/shared/images/image-storage";

export type PromotionsServiceDeps = {
  db: DbExecutor;
  uow: UnitOfWork;
  repository: (executor: DbExecutor) => PromotionRepository;
  images: ImageStorage;
};

/**
 * Promotions shown on the public site (M8). There is no delete: a promotion
 * is deactivated or its window ends. Writes run in one unit of work with the
 * `updated_at` the editor loaded as the concurrency check.
 */
export class PromotionsService {
  constructor(private readonly deps: PromotionsServiceDeps) {}

  private get reader(): PromotionRepository {
    return this.deps.repository(this.deps.db);
  }

  /** Every promotion with the database clock, so the panel can label each one live, scheduled or ended. */
  async list(): Promise<{ promotions: Promotion[]; nowMs: number }> {
    const [promotions, nowMs] = await Promise.all([this.reader.list(), this.reader.now()]);
    return { promotions, nowMs };
  }

  /** One promotion; NotFoundError if it does not exist. */
  async get(id: number): Promise<Promotion> {
    const promotion = await this.reader.find(id);
    if (!promotion) throw notFound();
    return promotion;
  }

  /** What the public site shows right now. */
  listLive(): Promise<PublicPromotion[]> {
    return this.reader.listLive();
  }

  async create(input: CreatePromotionInput): Promise<Promotion> {
    const data: PromotionFields = {
      title: input.title,
      description: input.description ?? null,
      imageUrl: input.imageUrl ?? null,
      startsAt: windowStartMs(input.startsOn ?? null),
      endsAt: windowEndMs(input.endsOn ?? null),
      active: input.active ?? true,
      sortOrder: input.sortOrder ?? 0,
    };
    this.assertOwnImage(data.imageUrl);
    return this.deps.uow.write(async (tx: Tx) => {
      const repo = this.deps.repository(tx);
      return (await repo.find(await repo.insert(data)))!;
    });
  }

  /** Edits or (de)activates a promotion. Fails with PROMOTION_CHANGED if someone saved it meanwhile. */
  async update(id: number, input: UpdatePromotionInput): Promise<Promotion> {
    const { expectedUpdatedAt, startsOn, endsOn, ...rest } = input;
    const changes: Partial<PromotionFields> = { ...rest };
    if (startsOn !== undefined) changes.startsAt = windowStartMs(startsOn);
    if (endsOn !== undefined) changes.endsAt = windowEndMs(endsOn);
    if (changes.imageUrl !== undefined) this.assertOwnImage(changes.imageUrl);
    return this.deps.uow.write(async (tx: Tx) => {
      const repo = this.deps.repository(tx);
      const current = await repo.find(id);
      if (!current) throw notFound();
      if (current.updatedAt !== expectedUpdatedAt) throw changed();
      // Only one bound may change: the stored window must stay ordered (CHECK promotions_window_order).
      const startsAt = changes.startsAt !== undefined ? changes.startsAt : current.startsAt;
      const endsAt = changes.endsAt !== undefined ? changes.endsAt : current.endsAt;
      if (startsAt !== null && endsAt !== null && endsAt < startsAt) {
        throw new ValidationError([{ path: "endsOn", message: "La fecha de fin no puede ser anterior a la de inicio." }]);
      }
      if ((await repo.update(id, expectedUpdatedAt, changes)) !== 1) throw changed();
      return (await repo.find(id))!;
    });
  }

  /** Only URLs of our own image storage may be saved (R6, R7: no third-party hosts). */
  private assertOwnImage(url: string | null | undefined): void {
    if (url && !this.deps.images.owns(url)) {
      throw new ValidationError([{ path: "imageUrl", message: "La imagen debe subirse desde el panel." }]);
    }
  }
}

const notFound = () => new NotFoundError("La promoción no existe.");
const changed = () =>
  new ConflictError("PROMOTION_CHANGED", "Otra persona modificó esta promoción. Recarga la página y vuelve a intentarlo.");
