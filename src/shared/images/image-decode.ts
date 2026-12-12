/**
 * Server-side decoding check of uploaded images (D-032). The signature check
 * in image-file.ts only reads the first bytes; this one reads the header with
 * sharp, caps the dimensions and decodes every pixel, so a file that starts
 * like a JPEG but is truncated or damaged is refused before it is stored.
 * Server only: sharp is a native module and never reaches the browser.
 */
import sharp from "sharp";
import type { ImageContentType } from "./image-file";

/** Longest accepted side, in pixels. */
export const MAX_IMAGE_SIDE_PX = 8000;

/** Most accepted pixels (40 MP). Also bounds the memory a decode can take. */
export const MAX_IMAGE_PIXELS = 40_000_000;

const SHARP_FORMAT: Record<ImageContentType, string> = { "image/jpeg": "jpeg", "image/png": "png", "image/webp": "webp" };

export type DecodeCheck =
  | { ok: true; width: number; height: number }
  | { ok: false; code: "IMAGE_CORRUPT" | "IMAGE_DIMENSIONS_TOO_LARGE"; message: string };

const CORRUPT: DecodeCheck = {
  ok: false,
  code: "IMAGE_CORRUPT",
  message: "No se pudo leer la imagen: el archivo está dañado o incompleto. Expórtala de nuevo e inténtalo otra vez.",
};

/** Whether `width` × `height` fits the caps. */
export function fitsImageCaps(width: number, height: number): boolean {
  return width <= MAX_IMAGE_SIDE_PX && height <= MAX_IMAGE_SIDE_PX && width * height <= MAX_IMAGE_PIXELS;
}

/**
 * Decodes `bytes`, already identified as `contentType` by its signature.
 * The header is read first, so an oversized image is refused without
 * decoding it (a tiny PNG can declare a huge canvas).
 */
export async function decodeImage(bytes: Uint8Array, contentType: ImageContentType): Promise<DecodeCheck> {
  let width: number | undefined;
  let height: number | undefined;
  try {
    const meta = await sharp(bytes).metadata();
    if (meta.format !== SHARP_FORMAT[contentType]) return CORRUPT;
    ({ width, height } = meta);
  } catch {
    return CORRUPT;
  }
  if (!width || !height) return CORRUPT;
  if (!fitsImageCaps(width, height)) {
    return {
      ok: false,
      code: "IMAGE_DIMENSIONS_TOO_LARGE",
      message: `La imagen mide ${width} × ${height} px; el máximo es ${MAX_IMAGE_SIDE_PX} px por lado y 40 megapíxeles. Redúcela antes de subirla.`,
    };
  }
  try {
    // stats() walks every pixel; failOn "error" turns truncation and bad data into a rejection.
    await sharp(bytes, { failOn: "error", limitInputPixels: MAX_IMAGE_PIXELS }).stats();
  } catch {
    return CORRUPT;
  }
  return { ok: true, width, height };
}
