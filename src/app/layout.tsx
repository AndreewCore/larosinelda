import type { Metadata } from "next";
import { Open_Sans } from "next/font/google";
import "./globals.css";

// Self-hosted at build time (D-005): no request reaches Google at runtime.
const openSans = Open_Sans({
  variable: "--font-open-sans",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "La Rosinelda",
  description: "Heladería La Rosinelda · Ibarra",
};

/** Root document: Spanish locale and the brand typeface for the whole app. */
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es" className={`${openSans.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
