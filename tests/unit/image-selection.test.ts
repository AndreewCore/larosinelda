import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isPhotoEntry, selectEntries, selectEntry, slugify } from "../../scripts/lib/image-selection";
import type { ImageManifest } from "@/db/image-manifest";

const ROOT = "Rosinelda /";
const PHOTOS = `${ROOT}FOTOS DE PRODUCTO/fotografias exportadas/`;

describe("image selection (D-014)", () => {
  it.each([
    [`${PHOTOS}17 waffles/._P1145909.jpg`, "macOS resource fork"],
    [`__MACOSX/${PHOTOS}17 waffles/P1145909.jpg`, "macOS metadata folder"],
    [`${ROOT}VIDEO PRODUCTOS/video vertical/video productos vertical.mp4`, "video"],
    [`${ROOT}Fonts/MyriadPro-Bold.otf`, "font"],
    [`${ROOT}DOCUMENTO BRANDING ROSINELDA ORIGINAL con mockups.pdf`, "PDF"],
  ])("excludes %s (%s)", (entry) => {
    expect(isPhotoEntry(entry)).toBe(false);
    expect(selectEntry(entry)).toBeNull();
  });

  it("maps exported product photos to their product line, dropping the shoot number", () => {
    expect(selectEntry(`${PHOTOS}04 copa mix/P1146137.jpg`)).toEqual({
      entry: `${PHOTOS}04 copa mix/P1146137.jpg`,
      kind: "product",
      group: "copa-mix",
      name: "p1146137",
    });
    expect(selectEntry(`${PHOTOS}13 Granizado natural/P1146110 Granizados de sabores.jpg`)).toMatchObject({
      group: "granizado-natural",
      name: "p1146110-granizados-de-sabores",
    });
  });

  it("keeps only the chosen artworks, the hero layers and the profile logo", () => {
    const arts = `${ROOT}FOTOS DE PRODUCTO/ARTES FOTOGRÁFICOS/`;
    expect(selectEntry(`${arts}ARTES Rosinelda 2da parte-09.jpg`)).toMatchObject({ kind: "art", group: "mocaccino" });
    expect(selectEntry(`${arts}ARTES Rosinelda 2da parte-08.jpg`)).toBeNull();
    expect(selectEntry(`${ROOT}Links/PRODUCTOS-03.png`)).toMatchObject({ kind: "site", group: "productos", name: "principal" });
    expect(selectEntry(`${ROOT}Links/FRUTAS ALTA-03.png`)).toMatchObject({ kind: "decor", group: "frutas" });
    expect(selectEntry(`${ROOT}Copia de foto perfil y portada ROSINELDA_Mesa de trabajo 1 copia 3.jpg`)).toMatchObject({ kind: "icon", group: "logo" });
    // Pink band outside the palette (D-018), blurred duplicate and the pink profile variant stay out.
    expect(selectEntry(`${ROOT}Copia de foto portada ROSINELDA v2.0-07.jpg`)).toBeNull();
    expect(selectEntry(`${ROOT}Links/FRUTAS DESENFOCADAS-03.png`)).toBeNull();
    expect(selectEntry(`${ROOT}Copia de foto perfil y portada ROSINELDA_Mesa de trabajo 1.png`)).toBeNull();
    expect(selectEntry(`${ROOT}VIDEO PRODUCTOS/video individuales horizontal/copa mix_1.mp4`)).toBeNull();
  });

  it("orders the selection deterministically", () => {
    const entries = [`${PHOTOS}06 banana split/P1145990.jpg`, `${PHOTOS}01 copa rosinelda/P1145962.jpg`, `${PHOTOS}06 banana split/P1145977.jpg`];
    expect(selectEntries(entries).map((s) => `${s.group}/${s.name}`)).toEqual([
      "banana-split/p1145977",
      "banana-split/p1145990",
      "copa-rosinelda/p1145962",
    ]);
  });

  it("slugifies Spanish names", () => {
    expect(slugify("  Fresas con Crema ")).toBe("fresas-con-crema");
    expect(slugify("Café · Ñandú")).toBe("cafe-nandu");
  });

  it("the committed manifest only lists WebP files that respect the ~5 MB budget", () => {
    const manifest = JSON.parse(readFileSync(new URL("../../assets/images/manifest.json", import.meta.url), "utf8")) as ImageManifest;
    const variants = manifest.images.flatMap((i) => Object.values(i.variants));
    expect(manifest.images.length).toBeGreaterThan(0);
    for (const v of variants) expect(v.path).toMatch(/^[a-z]+s\/[a-z0-9-]+\/[a-z0-9-]+-(1600|480)\.webp$/);
    expect(variants.reduce((sum, v) => sum + v.bytes, 0)).toBeLessThan(6 * 1024 * 1024);
    expect(new Set(manifest.images.map((i) => i.id)).size).toBe(manifest.images.length);
  });
});
