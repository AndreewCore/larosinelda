import type { UpdateSettingsInput } from "@/modules/settings/application/settings.dto";
import type { DbExecutor, Tx } from "@/shared/db/client";
import type { UnitOfWork } from "@/shared/db/uow";
import { ConflictError, NotFoundError } from "@/shared/errors";

export type Settings = { ivaRateBp: number; version: number; updatedAt: number; updatedBy: number | null };

export interface SettingsRepository {
  get(): Promise<Settings | null>;
  /** Sets the rate and bumps the version if still at `expectedVersion`; returns rows updated (0 or 1). */
  updateIvaRate(ivaRateBp: number, expectedVersion: number, userId: number): Promise<number>;
}

export type SettingsServiceDeps = {
  db: DbExecutor;
  uow: UnitOfWork;
  repository: (executor: DbExecutor) => SettingsRepository;
};

/** Business settings (R5): the IVA rate used by every new sale. */
export class SettingsService {
  constructor(private readonly deps: SettingsServiceDeps) {}

  /** Current settings; NotFoundError if the seed never created the row. */
  async get(): Promise<Settings> {
    const settings = await this.deps.repository(this.deps.db).get();
    if (!settings) throw notInitialised();
    return settings;
  }

  /**
   * Changes the IVA rate in one unit of work. Saving the same rate writes
   * nothing, so the version (D-011) only moves when quotes really go stale.
   */
  updateIva(input: UpdateSettingsInput, userId: number): Promise<Settings> {
    return this.deps.uow.write(async (tx: Tx) => {
      const repo = this.deps.repository(tx);
      const current = await repo.get();
      if (!current) throw notInitialised();
      if (current.version !== input.expectedVersion) throw settingsChanged();
      if (current.ivaRateBp === input.ivaRateBp) return current;
      if ((await repo.updateIvaRate(input.ivaRateBp, input.expectedVersion, userId)) !== 1) throw settingsChanged();
      return (await repo.get())!;
    });
  }
}

const notInitialised = () => new NotFoundError("Los ajustes no existen todavía: ejecuta el seed.");
const settingsChanged = () =>
  new ConflictError("SETTINGS_CHANGED", "Otra persona cambió los ajustes. Recarga la página y vuelve a intentarlo.");
