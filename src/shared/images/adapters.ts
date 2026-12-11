import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { put } from "@vercel/blob";
import { assertSafePathname, type ImageStorage } from "./image-storage";

/** Public Vercel Blob store (production and any environment with a token). */
export class VercelBlobStorage implements ImageStorage {
  readonly kind = "vercel-blob";

  constructor(private readonly token: string) {}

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
    return { url: blob.url };
  }

  owns(url: string): boolean {
    try {
      const { protocol, hostname } = new URL(url);
      return protocol === "https:" && hostname.endsWith(".public.blob.vercel-storage.com");
    } catch {
      return false;
    }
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

const CONTENT_TYPE_BY_EXTENSION: Record<string, string> = { webp: "image/webp", png: "image/png", jpg: "image/jpeg" };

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
