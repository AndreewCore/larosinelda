import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { FakeImageStorage, LocalDevStorage, VercelBlobStorage } from "@/shared/images/adapters";
import {
  assertImageStorageConfigured,
  createImageStorage,
  ImageStorageConfigError,
  resolveImageStorageMode,
} from "@/shared/images/config";
import { checkImageFile, detectImageType, MAX_IMAGE_BYTES } from "@/shared/images/image-file";
import { assertSafePathname } from "@/shared/images/image-storage";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50, 0x56]);

describe("image file validation", () => {
  it("detects JPEG, PNG and WebP from their signatures", () => {
    expect(detectImageType(JPEG)).toBe("image/jpeg");
    expect(detectImageType(PNG)).toBe("image/png");
    expect(detectImageType(WEBP)).toBe("image/webp");
  });

  it.each([
    ["GIF", new TextEncoder().encode("GIF89a....")],
    ["SVG (scriptable)", new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>")],
    ["PDF", new TextEncoder().encode("%PDF-1.7")],
    ["RIFF that is not WebP (WAV)", new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45])],
  ])("rejects %s whatever its name says", (_label, bytes) => {
    expect(checkImageFile(bytes)).toMatchObject({ ok: false, code: "IMAGE_TYPE_NOT_ALLOWED" });
  });

  it("enforces the size limit at exactly 4 MB", () => {
    const atLimit = new Uint8Array(MAX_IMAGE_BYTES);
    atLimit.set(JPEG);
    expect(checkImageFile(atLimit)).toEqual({ ok: true, contentType: "image/jpeg", extension: "jpg" });
    const over = new Uint8Array(MAX_IMAGE_BYTES + 1);
    over.set(JPEG);
    expect(checkImageFile(over)).toMatchObject({ ok: false, code: "IMAGE_TOO_LARGE" });
    expect(checkImageFile(new Uint8Array())).toMatchObject({ ok: false, code: "IMAGE_EMPTY" });
  });
});

describe("image storage configuration (D-014)", () => {
  it.each([
    [{ BLOB_READ_WRITE_TOKEN: "vercel_blob_rw_x" }, "vercel-blob"],
    [{ BLOB_READ_WRITE_TOKEN: "vercel_blob_rw_x", VERCEL: "1", VERCEL_ENV: "production" }, "vercel-blob"],
    [{ VERCEL: "1", VERCEL_ENV: "production" }, "missing-token"],
    [{ VERCEL: "1", VERCEL_ENV: "preview" }, "missing-token"],
    [{ BLOB_READ_WRITE_TOKEN: "  " }, "local-dev"],
    [{ NODE_ENV: "production" }, "local-dev"], // `next start` for e2e is not Vercel
    [{}, "local-dev"],
  ] as const)("%o → %s", (env, mode) => {
    expect(resolveImageStorageMode(env)).toBe(mode);
  });

  it("startup fails in Vercel production without a token, and only there", () => {
    expect(() => assertImageStorageConfigured({ VERCEL: "1", VERCEL_ENV: "production" })).toThrow(ImageStorageConfigError);
    expect(() => assertImageStorageConfigured({ VERCEL: "1", VERCEL_ENV: "preview" })).not.toThrow();
    expect(() => assertImageStorageConfigured({})).not.toThrow();
  });

  it("builds the adapter of each mode; a preview without token rejects uploads", async () => {
    expect(createImageStorage({ BLOB_READ_WRITE_TOKEN: "t" }).kind).toBe("vercel-blob");
    expect(createImageStorage({}).kind).toBe("local-dev");
    const preview = createImageStorage({ VERCEL: "1", VERCEL_ENV: "preview" });
    await expect(preview.put({ pathname: "a.png", data: PNG, contentType: "image/png" })).rejects.toThrow(ImageStorageConfigError);
  });
});

describe("image storage adapters", () => {
  const dir = mkdtempSync(join(tmpdir(), "rosinelda-uploads-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("LocalDevStorage writes below its root and serves from /uploads/", async () => {
    const local = new LocalDevStorage(dir);
    const { url } = await local.put({ pathname: "catalog/a/b.png", data: PNG, contentType: "image/png" });
    expect(url).toBe("/uploads/catalog/a/b.png");
    expect(readFileSync(join(dir, "catalog/a/b.png"))).toEqual(Buffer.from(PNG));
    expect(local.owns(url)).toBe(true);
    expect(local.owns("/uploads/../secret")).toBe(false);
    expect(local.owns("https://evil.test/x.png")).toBe(false);
  });

  it("FakeImageStorage records uploads and can fail on demand", async () => {
    const fake = new FakeImageStorage();
    const { url } = await fake.put({ pathname: "x/y.webp", data: WEBP, contentType: "image/webp" });
    expect(fake.owns(url)).toBe(true);
    expect(fake.files.get("x/y.webp")?.contentType).toBe("image/webp");
    fake.failWith = new Error("network down");
    await expect(fake.put({ pathname: "x/z.webp", data: WEBP, contentType: "image/webp" })).rejects.toThrow("network down");
  });

  it("VercelBlobStorage only owns public Blob URLs of its own store, over https", () => {
    const blob = new VercelBlobStorage("t", "abc123");
    expect(blob.owns("https://abc123.public.blob.vercel-storage.com/catalog/x.webp")).toBe(true);
    expect(blob.owns("https://other9.public.blob.vercel-storage.com/catalog/x.webp")).toBe(false);
    expect(blob.owns("http://abc123.public.blob.vercel-storage.com/catalog/x.webp")).toBe(false);
    expect(blob.owns("https://public.blob.vercel-storage.com.evil.test/x")).toBe(false);
    expect(blob.owns("no es url")).toBe(false);
  });

  it.each(["../x.png", "a//b.png", "/abs.png", "A.png", "a b.png", "a/../../b.png"])("rejects unsafe pathname %s", (p) => {
    expect(() => assertSafePathname(p)).toThrow();
  });
});

describe("local uploads fallback (D-022)", () => {
  const dir = mkdtempSync(join(tmpdir(), "rosinelda-read-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("LocalDevStorage.read returns stored images and nothing else", async () => {
    const local = new LocalDevStorage(dir);
    await local.put({ pathname: "catalog/uploads/a.webp", data: WEBP, contentType: "image/webp" });
    expect(await local.read("catalog/uploads/a.webp")).toEqual({ data: WEBP, contentType: "image/webp" });
    expect(await local.read("catalog/uploads/missing.webp")).toBeNull();
    expect(await local.read("../../etc/passwd")).toBeNull();
    expect(await local.read("catalog/uploads/a.txt")).toBeNull();
  });

  it("the /uploads route serves nothing when Vercel Blob is configured", async () => {
    const { GET } = await import("@/app/uploads/[...path]/route");
    const previous = process.env.BLOB_READ_WRITE_TOKEN;
    process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_test";
    try {
      const res = await GET(new Request("http://localhost/uploads/catalog/seed/copas/copa-mix.webp"), {
        params: Promise.resolve({ path: ["catalog", "seed", "copas", "copa-mix.webp"] }),
      });
      expect(res.status).toBe(404);
    } finally {
      if (previous === undefined) delete process.env.BLOB_READ_WRITE_TOKEN;
      else process.env.BLOB_READ_WRITE_TOKEN = previous;
    }
  });
});
