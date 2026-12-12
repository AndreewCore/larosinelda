import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import { blobStoreHost, BlobStoreMismatchError, FakeImageStorage, VercelBlobStorage } from "@/shared/images/adapters";
import { assertImageStorageConfigured, BlobStoreIdConfigError, createImageStorage, ImageStorageConfigError } from "@/shared/images/config";
import { decodeImage, fitsImageCaps, MAX_IMAGE_SIDE_PX } from "@/shared/images/image-decode";
import { storeUploadedImage } from "@/shared/images/image-storage";
import { UnprocessableError } from "@/shared/errors";

// Phase 8 (D-032): uploads are decoded, not only sniffed, and owns() accepts
// only the project's own Blob store.

const putMock = vi.hoisted(() => vi.fn());
vi.mock("@vercel/blob", () => ({ put: putMock }));
afterEach(() => putMock.mockReset());

/** A solid image of the given size and format, encoded by sharp. */
const image = (width: number, height: number, format: "jpeg" | "png" | "webp") =>
  sharp({ create: { width, height, channels: 3, background: "#61340E" } })[format]().toBuffer().then((b) => new Uint8Array(b));

/** The first `fraction` of the bytes: same signature and header, missing data. */
const truncated = (bytes: Uint8Array, fraction: number) => bytes.slice(0, Math.floor(bytes.length * fraction));

/** Overwrites the second half (except the trailer) with junk, keeping the header intact. */
function garbled(bytes: Uint8Array): Uint8Array {
  const copy = bytes.slice();
  for (let i = Math.floor(copy.length / 2); i < copy.length - 20; i++) copy[i] = 0x55;
  return copy;
}

describe("decodeImage: corrupt files with a valid signature (D-032)", () => {
  it.each(["jpeg", "png", "webp"] as const)("accepts a valid %s and reports its size", async (format) => {
    const bytes = await image(400, 300, format);
    await expect(decodeImage(bytes, `image/${format}`)).resolves.toEqual({ ok: true, width: 400, height: 300 });
  });

  it.each([
    ["jpeg", "truncated", (b: Uint8Array) => truncated(b, 0.6)],
    ["png", "truncated", (b: Uint8Array) => truncated(b, 0.6)],
    ["webp", "truncated", (b: Uint8Array) => truncated(b, 0.6)],
    ["jpeg", "garbled", garbled],
    ["png", "garbled", garbled],
    ["webp", "garbled", garbled],
    ["jpeg", "header only", (b: Uint8Array) => b.slice(0, 40)],
  ] as const)("refuses a %s that is %s", async (format, _label, damage) => {
    const bytes = damage(await image(400, 300, format));
    await expect(decodeImage(bytes, `image/${format}`)).resolves.toMatchObject({ ok: false, code: "IMAGE_CORRUPT" });
  });

  it("refuses a file whose content is another format than its signature claims", async () => {
    await expect(decodeImage(await image(10, 10, "png"), "image/jpeg")).resolves.toMatchObject({ ok: false, code: "IMAGE_CORRUPT" });
  });
});

describe("decodeImage: dimension caps (8000 px per side, 40 MP)", () => {
  it.each([
    [MAX_IMAGE_SIDE_PX - 1, 1, true],
    [MAX_IMAGE_SIDE_PX, 1, true],
    [MAX_IMAGE_SIDE_PX + 1, 1, false],
    [1, MAX_IMAGE_SIDE_PX + 1, false],
    [8000, 4999, true],
    [8000, 5000, true], // exactly 40 000 000 px
    [8000, 5001, false],
    [6324, 6324, true], // 39 992 976 px: a square just under 40 MP
    [6325, 6325, false], // 40 005 625 px: the megapixel cap binds before the side cap
  ])("fitsImageCaps(%i, %i) = %s", (w, h, expected) => {
    expect(fitsImageCaps(w, h)).toBe(expected);
  });

  it("refuses an image one pixel wider than the cap without decoding it, and accepts the cap itself", async () => {
    await expect(decodeImage(await image(MAX_IMAGE_SIDE_PX + 1, 1, "png"), "image/png")).resolves.toMatchObject({
      ok: false,
      code: "IMAGE_DIMENSIONS_TOO_LARGE",
      message: expect.stringContaining("8001 × 1 px"),
    });
    await expect(decodeImage(await image(MAX_IMAGE_SIDE_PX, 1, "png"), "image/png")).resolves.toMatchObject({ ok: true });
  });

  it("refuses a small file that declares more than 40 MP (decompression bomb)", async () => {
    const bomb = await image(6400, 6400, "png"); // 40.96 MP of one colour compresses to a few hundred KB
    expect(bomb.length).toBeLessThan(1024 * 1024); // well under the 4 MB byte limit
    await expect(decodeImage(bomb, "image/png")).resolves.toMatchObject({ ok: false, code: "IMAGE_DIMENSIONS_TOO_LARGE" });
  });
});

describe("storeUploadedImage decodes before storing", () => {
  it("a corrupt or oversized file is a 422 and nothing is stored; a valid one is stored", async () => {
    const storage = new FakeImageStorage();
    const corrupt = storeUploadedImage(storage, truncated(await image(400, 300, "jpeg"), 0.6), "catalog/uploads", () => "a");
    await expect(corrupt).rejects.toBeInstanceOf(UnprocessableError);
    await expect(corrupt).rejects.toMatchObject({ code: "IMAGE_CORRUPT" });
    await expect(storeUploadedImage(storage, await image(MAX_IMAGE_SIDE_PX + 1, 1, "png"), "catalog/uploads", () => "b")).rejects.toMatchObject({
      code: "IMAGE_DIMENSIONS_TOO_LARGE",
    });
    expect(storage.files.size).toBe(0);
    await expect(storeUploadedImage(storage, await image(40, 30, "webp"), "catalog/uploads", () => "c")).resolves.toEqual({
      url: `${FakeImageStorage.BASE_URL}catalog/uploads/c.webp`,
    });
  });
});

describe("VercelBlobStorage.owns(): only the project's own store (D-032)", () => {
  const own = "https://abc123.public.blob.vercel-storage.com/catalog/seed/copa-480.webp";

  it("derives the host from the public store id, with or without the store_ prefix, case-insensitive", () => {
    expect(blobStoreHost("abc123")).toBe("abc123.public.blob.vercel-storage.com");
    expect(blobStoreHost(" store_ABC123 ")).toBe("abc123.public.blob.vercel-storage.com");
    for (const bad of [undefined, "", "  ", "abc.evil", "abc/1", "store_"]) expect(blobStoreHost(bad)).toBeNull();
  });

  it.each([
    [own, true],
    ["https://ABC123.public.blob.vercel-storage.com/site/uploads/x.png", true],
    ["https://other9.public.blob.vercel-storage.com/catalog/seed/copa-480.webp", false],
    ["https://abc123.private.blob.vercel-storage.com/x.png", false],
    ["http://abc123.public.blob.vercel-storage.com/x.png", false],
    ["https://abc123.public.blob.vercel-storage.com.evil.test/x.png", false],
    ["https://abc123.public.blob.vercel-storage.com/", false],
    ["//abc123.public.blob.vercel-storage.com/x.png", false],
    ["no es url", false],
  ])("%s → %s", (url, expected) => {
    expect(new VercelBlobStorage("t", "abc123").owns(url)).toBe(expected);
  });

  it("without a store id it owns nothing until a put() reveals the host, then only that host", async () => {
    putMock.mockResolvedValue({ url: "https://abc123.public.blob.vercel-storage.com/catalog/uploads/n.png" });
    const blob = new VercelBlobStorage("t");
    expect(blob.owns(own)).toBe(false);
    await blob.put({ pathname: "catalog/uploads/n.png", data: new Uint8Array([1]), contentType: "image/png" });
    expect(blob.owns(own)).toBe(true);
    expect(blob.owns("https://other9.public.blob.vercel-storage.com/x.png")).toBe(false);
  });

  it("a store id that names another store fails the upload instead of saving unusable URLs", async () => {
    putMock.mockResolvedValue({ url: "https://abc123.public.blob.vercel-storage.com/catalog/uploads/n.png" });
    const blob = new VercelBlobStorage("t", "other9");
    await expect(blob.put({ pathname: "catalog/uploads/n.png", data: new Uint8Array([1]), contentType: "image/png" })).rejects.toBeInstanceOf(
      BlobStoreMismatchError,
    );
    expect(blob.owns(own)).toBe(false);
  });

  it("createImageStorage passes BLOB_STORE_ID to the Blob adapter and to the preview without token", () => {
    expect(createImageStorage({ BLOB_READ_WRITE_TOKEN: "t", BLOB_STORE_ID: "abc123" }).owns(own)).toBe(true);
    expect(createImageStorage({ BLOB_READ_WRITE_TOKEN: "t" }).owns(own)).toBe(false);
    expect(createImageStorage({ VERCEL: "1", VERCEL_ENV: "preview", BLOB_STORE_ID: "abc123" }).owns(own)).toBe(true);
  });

  it("Vercel production does not boot without a valid BLOB_STORE_ID; other environments do", () => {
    const prod = { VERCEL: "1", VERCEL_ENV: "production", BLOB_READ_WRITE_TOKEN: "t" };
    expect(() => assertImageStorageConfigured(prod)).toThrow(BlobStoreIdConfigError);
    expect(() => assertImageStorageConfigured({ ...prod, BLOB_STORE_ID: "abc.evil" })).toThrow(BlobStoreIdConfigError);
    expect(() => assertImageStorageConfigured({ ...prod, BLOB_STORE_ID: "abc123" })).not.toThrow();
    expect(() => assertImageStorageConfigured({ VERCEL: "1", VERCEL_ENV: "production" })).toThrow(ImageStorageConfigError);
    expect(() => assertImageStorageConfigured({ VERCEL: "1", VERCEL_ENV: "preview", BLOB_READ_WRITE_TOKEN: "t" })).not.toThrow();
    expect(() => assertImageStorageConfigured({})).not.toThrow();
  });
});
