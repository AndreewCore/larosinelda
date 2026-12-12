import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";
import { selectEntries, type SelectedImage } from "./lib/image-selection";
import { IMAGE_WIDTHS, type ImageManifest, type ManifestImage } from "../src/db/image-manifest";

/**
 * `pnpm prepare-images [zip]`: turns the selected photos of the client's
 * archive into WebP files (1600 and 480 px wide) in assets/images/** plus
 * manifest.json (D-014), the template's decoration into public/brand/decor/
 * and the app icons into src/app (D-031). The archive is only read; the selected entries are
 * extracted to a temporary folder outside the repository and removed after.
 * Needs the `unzip` command.
 */

const run = promisify(execFile);
const ROOT = resolve(import.meta.dirname, "..");
const OUT = join(ROOT, "assets/images");
const DECOR_OUT = join(ROOT, "public/brand/decor");
const APP_DIR = join(ROOT, "src/app");
/** Width of decoration layers: they span the hero, which never renders wider than 1152 CSS px. */
const DECOR_WIDTH = 1600;
/** Next's file conventions: `icon.png` for browsers, `apple-icon.png` for the iOS home screen. */
const ICONS = [
  { file: "icon.png", size: 192 },
  { file: "apple-icon.png", size: 180 },
] as const;
const DEFAULT_ZIP = "Rosinelda -20261211T054808Z-1-001.zip";
// Visually tuned: product photos stay sharp on retina cards; the whole set stays near 5 MB.
const QUALITY: Record<(typeof IMAGE_WIDTHS)[number], number> = { 1600: 70, 480: 72 };

/** Lists the archive and extracts only the selected entries into `dir`. */
async function extract(zip: string, dir: string): Promise<SelectedImage[]> {
  const { stdout } = await run("unzip", ["-Z1", zip], { maxBuffer: 16 * 1024 * 1024 });
  const selected = selectEntries(stdout.split("\n").filter(Boolean));
  if (selected.length === 0) throw new Error(`No selectable photos in ${zip}`);
  // -qq: quiet; entries are passed literally (none contain unzip wildcards).
  await run("unzip", ["-qq", "-o", zip, ...selected.map((s) => s.entry), "-d", dir], { maxBuffer: 16 * 1024 * 1024 });
  return selected;
}

/** Writes both WebP widths of one photo and describes them for the manifest. */
async function convert(image: SelectedImage, source: string): Promise<ManifestImage> {
  const variants = {} as ManifestImage["variants"];
  for (const width of IMAGE_WIDTHS) {
    const path = `${image.kind}s/${image.group}/${image.name}-${width}.webp`;
    const target = join(OUT, path);
    mkdirSync(dirname(target), { recursive: true });
    // rotate() applies the EXIF orientation of camera JPEGs before resizing.
    const info = await sharp(source)
      .rotate()
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: QUALITY[width], effort: 6 })
      .toFile(target);
    variants[width] = { path, width: info.width, height: info.height, bytes: info.size };
  }
  // main() sends decor and icons elsewhere, so only seeded kinds reach the manifest.
  return { id: `${image.kind}s/${image.group}/${image.name}`, kind: image.kind as ManifestImage["kind"], group: image.group, source: image.entry, variants };
}

/** One WebP of a template layer, transparency kept (no manifest: it is not seeded). */
async function convertDecor(image: SelectedImage, source: string): Promise<number> {
  mkdirSync(DECOR_OUT, { recursive: true });
  const info = await sharp(source).resize({ width: DECOR_WIDTH, withoutEnlargement: true }).webp({ quality: 80, alphaQuality: 90, effort: 6 }).toFile(join(DECOR_OUT, `${image.name}.webp`));
  return info.size;
}

/** PNG app icons (browsers do not all accept WebP favicons), palette-compressed. */
async function convertIcons(source: string): Promise<number> {
  let bytes = 0;
  for (const { file, size } of ICONS) {
    const info = await sharp(source).resize(size, size, { fit: "cover" }).png({ palette: true, compressionLevel: 9 }).toFile(join(APP_DIR, file));
    bytes += info.size;
  }
  return bytes;
}

/** Converts the archive, dropping byte-identical duplicates, and writes the manifest. */
async function main(): Promise<void> {
  const zip = resolve(process.argv[2] ?? join(ROOT, DEFAULT_ZIP));
  statSync(zip); // clear error if the archive is missing
  const work = mkdtempSync(join(tmpdir(), "rosinelda-images-"));
  try {
    const selected = await extract(zip, work);
    rmSync(OUT, { recursive: true, force: true }); // only generated files live here
    rmSync(DECOR_OUT, { recursive: true, force: true }); // likewise
    mkdirSync(OUT, { recursive: true });
    let templateBytes = 0;

    const seen = new Map<string, string>();
    const images: ManifestImage[] = [];
    for (const image of selected) {
      const source = join(work, image.entry);
      const digest = createHash("sha256").update(readFileSync(source)).digest("hex");
      const original = seen.get(digest);
      if (original) {
        console.log(`skip duplicate: ${image.entry} (same bytes as ${original})`);
        continue;
      }
      seen.set(digest, image.entry);
      if (image.kind === "decor") templateBytes += await convertDecor(image, source);
      else if (image.kind === "icon") templateBytes += await convertIcons(source);
      else images.push(await convert(image, source));
    }

    const manifest: ImageManifest = { widths: [...IMAGE_WIDTHS], images };
    writeFileSync(join(OUT, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    const bytes = images.flatMap((i) => Object.values(i.variants)).reduce((sum, v) => sum + v.bytes, 0);
    console.log(
      `${images.length} images × ${IMAGE_WIDTHS.length} widths = ${images.length * IMAGE_WIDTHS.length} WebP files, ` +
        `${(bytes / 1024 / 1024).toFixed(2)} MB in ${relative(ROOT, OUT)}/; decoration and icons ${(templateBytes / 1024).toFixed(0)} KB`,
    );
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
