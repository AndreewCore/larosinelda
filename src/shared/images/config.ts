import { blobStoreHost, LocalDevStorage, VercelBlobStorage } from "./adapters";
import type { ImageStorage } from "./image-storage";

type Env = Record<string, string | undefined>;

/**
 * Which adapter the environment calls for (D-014):
 * - a `BLOB_READ_WRITE_TOKEN` always means Vercel Blob;
 * - without it, Vercel production is a configuration error (startup fails);
 * - other Vercel deployments (preview) have a read-only disk, so uploads are
 *   unavailable until a token is configured;
 * - anywhere else (local dev, `next start` for e2e) files go to public/uploads/.
 */
export function resolveImageStorageMode(env: Env): "vercel-blob" | "local-dev" | "missing-token" {
  if (env.BLOB_READ_WRITE_TOKEN?.trim()) return "vercel-blob";
  if (env.VERCEL === "1" || env.VERCEL_ENV) return "missing-token";
  return "local-dev";
}

export class ImageStorageConfigError extends Error {
  constructor() {
    super("BLOB_READ_WRITE_TOKEN is required on Vercel: images are stored in Vercel Blob (R6, D-014).");
    this.name = "ImageStorageConfigError";
  }
}

export class BlobStoreIdConfigError extends Error {
  constructor() {
    super("BLOB_STORE_ID is required on Vercel production: only URLs of the project's own Blob store are accepted (D-032).");
    this.name = "BlobStoreIdConfigError";
  }
}

/**
 * Called at server startup (instrumentation.ts): production without a Blob
 * token must not boot, nor without the store id that owns() checks against
 * (otherwise saving a seeded picture would be refused as foreign).
 */
export function assertImageStorageConfigured(env: Env): void {
  if (env.VERCEL_ENV !== "production") return;
  if (resolveImageStorageMode(env) === "missing-token") throw new ImageStorageConfigError();
  if (blobStoreHost(env.BLOB_STORE_ID) === null) throw new BlobStoreIdConfigError();
}

/** Storage that rejects every upload; used on Vercel previews without a token. */
class MissingTokenStorage implements ImageStorage {
  readonly kind = "vercel-blob";

  constructor(private readonly storeId: string | undefined) {}

  async put(): Promise<{ url: string }> {
    throw new ImageStorageConfigError();
  }

  owns(url: string): boolean {
    return new VercelBlobStorage("", this.storeId).owns(url);
  }
}

/** Builds the adapter for this environment. */
export function createImageStorage(env: Env): ImageStorage {
  switch (resolveImageStorageMode(env)) {
    case "vercel-blob":
      return new VercelBlobStorage(env.BLOB_READ_WRITE_TOKEN!.trim(), env.BLOB_STORE_ID);
    case "missing-token":
      return new MissingTokenStorage(env.BLOB_STORE_ID);
    case "local-dev":
      return new LocalDevStorage();
  }
}
