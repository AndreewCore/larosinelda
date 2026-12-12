import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { BrandLogo } from "@/components/brand/brand-logo";
import { StaffNav, StaffNavLinks, type NavItem } from "./staff-nav";
import { UserMenu, UserMenuSkeleton } from "./user-menu";

/**
 * Frame shared by /admin and /pos. The frame itself is static (prerendered into
 * the shell); only the user menu reads the session, behind its own boundary.
 * It does not authorise anything: each page checks access itself, because a
 * layout does not stop its children from rendering.
 */
export function StaffShell({ area, nav, children }: { area: string; nav: readonly NavItem[]; children: ReactNode }) {
  return (
    <div className="flex min-h-full flex-1 flex-col bg-muted print:bg-transparent">
      <header className="sticky top-0 z-10 border-b border-border bg-background print:hidden">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2">
          <Link href={nav[0]?.href ?? "/"} className="flex items-center gap-3 rounded-lg focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
            <BrandLogo width={52} />
            <span className="hidden text-sm font-bold uppercase tracking-wide text-brand-brown-light sm:inline">{area}</span>
          </Link>
          <div className="order-last w-full sm:order-none sm:w-auto sm:flex-1">
            <Suspense fallback={<StaffNavLinks items={nav} pathname={null} />}>
              <StaffNav items={nav} />
            </Suspense>
          </div>
          <div className="ml-auto">
            <Suspense fallback={<UserMenuSkeleton />}>
              <UserMenu />
            </Suspense>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 print:max-w-none print:p-0">{children}</main>
    </div>
  );
}
