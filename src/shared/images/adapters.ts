import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { put } from "@vercel/blob";
import { assertSafePathname, type ImageStorage } from "./image-storage";

/**
 * Host of a public Blob store from its id (`BLOB_STORE_ID`, with or without
 * the `store_` prefix), or null if the id is malformed. The id is public: it is
 * the first label of every URL the store serves (D-032).
 */
export function blobStoreHost(storeId: string | undefined): string | null {
  const id = storeId?.trim().toLowerCase().replace(/^store_/, "");
  return id && /^[a-z0-9]+$/.test(id) ? `${id}.public.blob.vercel-storage.com` : null;
}

/** Whether `url` is an https URL on exactly `host`, with a path. */
function isUrlOnHost(url: string, host: string | null): boolean {
  if (host === null) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && parsed.hostname === host && parsed.pathname.length > 1;
  } catch {
    return false;
  }
}

/**
 * Public Vercel Blob store (production and any environment with a token).
 * Only URLs of this project's own store are accepted (D-032): its host comes
 * from `BLOB_STORE_ID` or, failing that, from the URL the first `put()`
 * returns. The token is never parsed for it.
 */
export class VercelBlobStorage implements ImageStorage {
  readonly kind = "vercel-blob";
  private host: string | null;

  constructor(
    private readonly token: string,
    storeId?: string,
  ) {
    this.host = blobStoreHost(storeId);
  }

  async put({ pathname, data, contentType }: { pathname: string; data: Uint8Array; contentType: string }) {
    assertSafePathname(pathname);
    const blob = await put(pathname, Buffer.from(data), {
      access: "public",
      token: this.token,
      contentType,
      // Callers choose unique pathnames (uploads) or stable ones (seed), so
      // the name is kept as given and a re-run overwrites instead of piling up.
      addRandomSuffix: false,
      allowOverwrite: true,
    });
    const host = new URL(blob.url).hostname;
    // A store id that names another store would make every saved URL "foreign"; fail loudly instead.
    if (this.host !== null && this.host !== host) throw new BlobStoreMismatchError();
    this.host = host;
    return { url: blob.url };
  }

  owns(url: string): boolean {
    return isUrlOnHost(url, this.host);
  }
}

/** BLOB_STORE_ID names a different store than the one the token writes to. */
export class BlobStoreMismatchError extends Error {
  constructor() {
    super("BLOB_STORE_ID does not match the store of BLOB_READ_WRITE_TOKEN (D-032).");
    this.name = "BlobStoreMismatchError";
  }
}

/**
 * Local development without a Blob token: files under public/uploads/ (git
 * ignored), served by Next at /uploads/…. Never used on Vercel, whose file
 * system is read-only.
 */
export class LocalDevStorage implements ImageStorage {
  readonly kind = "local-dev";

  constructor(private readonly rootDir = join(process.cwd(), "public", "uploads")) {}

  async put({ pathname, data }: { pathname: string; data: Uint8Array; contentType: string }) {
    assertSafePathname(pathname);
    const target = join(this.rootDir, pathname);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, data);
    return { url: `/uploads/${pathname}` };
  }

  owns(url: string): boolean {
    return /^\/uploads\/[a-z0-9][a-z0-9/_.-]*$/.test(url) && !url.includes("..");
  }

  /**
   * Reads a stored file back, or null if missing or not an image name. Only
   * for the /uploads fallback route: `next start` serves the public/ files
   * that existed when it started, so later uploads need this path (D-022).
   */
  async read(pathname: string): Promise<{ data: Uint8Array; contentType: string } | null> {
    try {
      assertSafePathname(pathname);
    } catch {
      return null;
    }
    const contentType = CONTENT_TYPE_BY_EXTENSION[pathname.split(".").pop() ?? ""];
    if (!contentType) return null;
    try {
      return { data: new Uint8Array(await readFile(join(this.rootDir, pathname))), contentType };
    } catch {
      return null;
    }
  }
}

// mp4/webm: the seeded presentation video (D-037) also lives under site/seed/.
const CONTENT_TYPE_BY_EXTENSION: Record<string, string> = { webp: "image/webp", png: "image/png", jpg: "image/jpeg", mp4: "video/mp4", webm: "video/webm" };

/** In-memory storage for tests: records every upload and can be told to fail. */
export class FakeImageStorage implements ImageStorage {
  static readonly BASE_URL = "https://images.fake.test/";
  readonly kind = "fake";
  readonly files = new Map<string, { data: Uint8Array; contentType: string }>();
  /** Set to make the next uploads reject, e.g. to test that nothing is written to the database. */
  failWith: Error | null = null;

  async put({ pathname, data, contentType }: { pathname: string; data: Uint8Array; contentType: string }) {
    assertSafePathname(pathname);
    if (this.failWith) throw this.failWith;
    this.files.set(pathname, { data, contentType });
    return { url: `${FakeImageStorage.BASE_URL}${pathname}` };
  }

  owns(url: string): boolean {
    return url.startsWith(FakeImageStorage.BASE_URL);
  }
}
