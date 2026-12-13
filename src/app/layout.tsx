import type { Metadata } from "next";
import { Open_Sans } from "next/font/google";
import { preconnect } from "react-dom";
import { BRAND_FONT_URL } from "@/components/brand/brand-font";
import { buildRootMetadata } from "@/shared/seo";
import "./globals.css";

// Technical fallback for Myriad Pro (D-018), self-hosted at build time (D-005): no request reaches Google at runtime.
const openSans = Open_Sans({
  variable: "--font-open-sans",
  subsets: ["latin"],
  display: "swap",
});

// metadataBase comes from NEXT_PUBLIC_SITE_URL or VERCEL_PROJECT_PRODUCTION_URL at build time (D-031).
export const metadata: Metadata = buildRootMetadata(process.env);

/** Root document: Ecuadorian Spanish locale and the brand typeface for the whole app. */
export default function RootLayout({ children }: LayoutProps<"/">) {
  // Myriad Pro comes from our Blob store (D-018): open the connection before the CSS asks for it.
  preconnect(new URL(BRAND_FONT_URL).origin, { crossOrigin: "anonymous" });
  return (
    // suppressHydrationWarning: the staff sidebar's boot script may set its state attribute here before hydration (D-042).
    <html lang="es-EC" className={`${openSans.variable} h-full antialiased`} suppressHydrationWarning>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
