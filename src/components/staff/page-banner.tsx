import type { ReactNode } from "react";

/** Brown page banner with the page heading (brand: main brown for titles and banners). */
export function PageBanner({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <section className="mb-6 rounded-2xl bg-brand-brown px-6 py-6 text-brand-white shadow-sm">
      <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
      {children ? <div className="mt-1 text-base">{children}</div> : null}
    </section>
  );
}
