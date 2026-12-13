import type { Metadata } from "next";
import { Open_Sans } from "next/font/google";
import { MYRIAD_PRO_STYLESHEET } from "@/components/brand/brand-font";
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
  return (
    <html lang="es-EC" className={`${openSans.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        {/* React hoists it into <head>; absent until Myriad Pro has a web licence. */}
        {MYRIAD_PRO_STYLESHEET ? <link rel="stylesheet" href={MYRIAD_PRO_STYLESHEET} precedence="default" /> : null}
        {children}
      </body>
    </html>
  );
}
