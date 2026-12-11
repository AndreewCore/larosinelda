import { and, eq, sql } from "drizzle-orm";
import { settings } from "@/db/schema";
import { DB_NOW_MS } from "@/db/schema/_columns";
import type { Settings, SettingsRepository } from "@/modules/settings/application/settings-service";
import type { DbExecutor } from "@/shared/db/client";

/** The single settings row (`id = 1`) through Drizzle. */
export class DrizzleSettingsRepository implements SettingsRepository {
  constructor(private readonly db: DbExecutor) {}

  async get(): Promise<Settings | null> {
    const [row] = await this.db
      .select({ ivaRateBp: settings.ivaRateBp, version: settings.version, updatedAt: settings.updatedAt, updatedBy: settings.updatedBy })
      .from(settings)
      .where(eq(settings.id, 1))
      .limit(1);
    return row ?? null;
  }

  async updateIvaRate(ivaRateBp: number, expectedVersion: number, userId: number): Promise<number> {
    const result = await this.db
      .update(settings)
      .set({ ivaRateBp, version: sql`${settings.version} + 1`, updatedAt: DB_NOW_MS, updatedBy: userId })
      .where(and(eq(settings.id, 1), eq(settings.version, expectedVersion)))
      .run();
    return result.rowsAffected;
  }
}
