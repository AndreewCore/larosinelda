import { UnprocessableError } from "@/shared/errors";
import { decodeImage } from "@/shared/images/image-decode";
import { checkImageFile } from "@/shared/images/image-file";

/**
 * Port for storing public images (catalogue, site, promotions). Production
 * uses Vercel Blob; local development a folder under public/; tests an
 * in-memory fake (D-014, ARCHITECTURE §12).
 */
export interface ImageStorage {
  /** Which adapter this is, for logs and the seed summary. */
  readonly kind: "vercel-blob" | "local-dev" | "fake";
  /**
   * Stores the bytes under `pathname` (e.g. "catalog/seed/copa-mix-480.webp")
   * and returns the public URL. Writing the same pathname again replaces it,
   * which keeps the seed repeatable.
   */
  put(input: { pathname: string; data: Uint8Array; contentType: string }): Promise<{ url: string }>;
  /** True if `url` points into this storage, so products never reference arbitrary hosts (R7). */
  owns(url: string): boolean;
}

/** Rejects pathnames that could escape their folder or need escaping in a URL. */
export function assertSafePathname(pathname: string): void {
  if (!/^[a-z0-9][a-z0-9/_.-]*$/.test(pathname) || pathname.includes("..") || pathname.includes("//")) {
    throw new Error(`Unsafe image pathname: ${pathname}`);
  }
}

/**
 * Validates an uploaded image by its bytes (signature, 4 MB, then a full
 * decode with the dimension caps of D-032) and stores it as
 * `<folder>/<id>.<ext>`. Shared by every panel upload (catalogue, site,
 * promotions); the URL is saved later, with the record that uses it.
 */
export async function storeUploadedImage(
  images: ImageStorage,
  data: Uint8Array,
  folder: string,
  newId: () => string = () => crypto.randomUUID(),
): Promise<{ url: string }> {
  const check = checkImageFile(data);
  if (!check.ok) throw new UnprocessableError(check.code, check.message);
  const decoded = await decodeImage(data, check.contentType);
  if (!decoded.ok) throw new UnprocessableError(decoded.code, decoded.message);
  return images.put({ pathname: `${folder}/${newId()}.${check.extension}`, data, contentType: check.contentType });
}
