import { cn } from "@/lib/utils";

// Kept out of nav-drawer.tsx (a client module) so server components can call it too.

/** One link of a drawer: a 48 px touch target; the current section in yellow with brown text (D-018). */
export function drawerLinkClass(active: boolean): string {
  return cn(
    "flex h-12 items-center rounded-xl px-4 font-heading text-base font-bold outline-none",
    "focus-visible:ring-3 focus-visible:ring-ring/50",
    active ? "bg-brand-yellow text-brand-brown" : "text-brand-brown hover:bg-muted",
  );
}
