import { BrandLogo } from "@/components/brand/brand-logo";

/**
 * Temporary landing placeholder until phase 7 replaces it with the public
 * promotional site rendered from the database.
 */
export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 p-8">
      <BrandLogo width={220} preload />
      <h1 className="text-3xl font-bold tracking-tight">La Rosinelda</h1>
    </main>
  );
}
