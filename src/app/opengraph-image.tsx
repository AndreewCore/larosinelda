import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { BRAND_COLORS } from "@/components/brand/tokens";

export const alt = "La Rosinelda · Heladería en Ibarra";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/**
 * Shared-link preview (Open Graph and Twitter): the official logo with the
 * brand palette and Open Sans (D-018). Generated at build time from files in
 * the repository; it reads no database, so it never shows stale shop data.
 */
export default async function OpenGraphImage() {
  const [logo, regular, extraBold] = await Promise.all([
    readFile(join(process.cwd(), "public/brand/rosinelda-logo.svg")),
    readFile(join(process.cwd(), "assets/fonts/open-sans-latin-400-normal.woff")),
    readFile(join(process.cwd(), "assets/fonts/open-sans-latin-800-normal.woff")),
  ]);
  const logoSrc = `data:image/svg+xml;base64,${logo.toString("base64")}`;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: BRAND_COLORS.white }}>
        <div style={{ flex: 1, display: "flex", alignItems: "center", padding: "0 80px", gap: 64 }}>
          <img src={logoSrc} width={380} height={395} alt="" />
          <div style={{ display: "flex", flexDirection: "column", color: BRAND_COLORS.brown }}>
            <div style={{ fontSize: 84, fontWeight: 800, lineHeight: 1.05 }}>La Rosinelda</div>
            <div style={{ fontSize: 40, marginTop: 20, color: BRAND_COLORS.brown }}>Heladería en Ibarra</div>
            <div style={{ display: "flex", marginTop: 36 }}>
              <div style={{ fontSize: 28, fontWeight: 800, background: BRAND_COLORS.yellow, color: BRAND_COLORS.brown, padding: "8px 20px", borderRadius: 12 }}>
                Carta · Promociones · Contacto
              </div>
            </div>
          </div>
        </div>
        <div style={{ display: "flex", height: 28 }}>
          <div style={{ flex: 1, background: BRAND_COLORS.red }} />
          <div style={{ flex: 1, background: BRAND_COLORS.sky }} />
          <div style={{ flex: 1, background: BRAND_COLORS.beige }} />
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: "Open Sans", data: regular, weight: 400, style: "normal" },
        { name: "Open Sans", data: extraBold, weight: 800, style: "normal" },
      ],
    },
  );
}
