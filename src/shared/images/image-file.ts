/**
 * Validation of uploaded image files (R6). Pure: the type is decided from the
 * file's own bytes, never from the name or the client-sent MIME type.
 */

/**
 * Largest accepted upload. Vercel Functions reject request bodies over 4.5 MB,
 * so 4 MB leaves room for the multipart envelope.
 */
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

export const IMAGE_TYPES = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
} as const;
export type ImageContentType = keyof typeof IMAGE_TYPES;

/** Whether `bytes` starts with `signature` at `offset`. */
function startsWith(bytes: Uint8Array, signature: readonly number[], offset = 0): boolean {
  return signature.every((b, i) => bytes[offset + i] === b);
}

/** The content type from the file signature (JPEG, PNG or WebP), or null for anything else. */
export function detectImageType(bytes: Uint8Array): ImageContentType | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  // RIFF....WEBP
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  return null;
}

export type ImageCheck =
  | { ok: true; contentType: ImageContentType; extension: string }
  | { ok: false; code: "IMAGE_EMPTY" | "IMAGE_TOO_LARGE" | "IMAGE_TYPE_NOT_ALLOWED"; message: string };

/** Accepts non-empty JPEG, PNG or WebP files up to MAX_IMAGE_BYTES. */
export function checkImageFile(bytes: Uint8Array): ImageCheck {
  if (bytes.length === 0) return { ok: false, code: "IMAGE_EMPTY", message: "El archivo está vacío." };
  if (bytes.length > MAX_IMAGE_BYTES) {
    return { ok: false, code: "IMAGE_TOO_LARGE", message: "La imagen supera el máximo de 4 MB." };
  }
  const contentType = detectImageType(bytes);
  if (!contentType) {
    return { ok: false, code: "IMAGE_TYPE_NOT_ALLOWED", message: "Solo se aceptan imágenes JPEG, PNG o WebP." };
  }
  return { ok: true, contentType, extension: IMAGE_TYPES[contentType] };
}
