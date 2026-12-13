import { readFileSync } from "node:fs";
import { BRAND_FONT_PATHNAME } from "@/components/brand/brand-font";
import { VercelBlobStorage } from "@/shared/images/adapters";

/**
 * `pnpm upload:brand-font <file.woff2>` (D-018): uploads Myriad Pro Bold to
 * this project's public Blob store at a fixed pathname, overwriting the
 * previous copy, so the URL in globals.css never changes. The font is
 * commercial: the .woff2 is built outside the repository and never committed.
 * Reads BLOB_READ_WRITE_TOKEN and BLOB_STORE_ID from .env.production.local
 * (Node's --env-file) and never prints them; only the public URL is shown.
 */
async function main(): Promise<void> {
  const file = process.argv[2];
  if (!file) throw new Error("usage: pnpm upload:brand-font <path/to/myriad-pro-bold.woff2>");
  const data = readFileSync(file);
  // A WOFF2 file starts with «wOF2»; anything else would be served with the wrong type.
  if (data.subarray(0, 4).toString("latin1") !== "wOF2") throw new Error(`${file} is not a WOFF2 file`);
  const missing = ["BLOB_READ_WRITE_TOKEN", "BLOB_STORE_ID"].filter((name) => !process.env[name]?.trim());
  if (missing.length > 0) throw new Error(`missing in the environment: ${missing.join(", ")}`);

  // With the store id, a token of another store fails instead of uploading there (D-032).
  const storage = new VercelBlobStorage(process.env.BLOB_READ_WRITE_TOKEN!, process.env.BLOB_STORE_ID);
  const { url } = await storage.put({ pathname: BRAND_FONT_PATHNAME, data, contentType: "font/woff2" });
  console.log(`brand font uploaded (${data.length} bytes): ${url}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
