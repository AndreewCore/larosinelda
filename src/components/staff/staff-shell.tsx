import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { AnimatedBrandLogo } from "@/components/brand/interaction/animated-logo";
import type { Role } from "@/modules/auth/domain/roles";
import { getSessionUser } from "@/shared/auth/dal";
import { StaffDrawerLinks, StaffNav, StaffNavDrawer, StaffNavLinks, type NavItem } from "./staff-nav";
import { UserMenu, UserMenuSkeleton } from "./user-menu";

/**
 * Frame shared by /admin and /pos. The frame itself is static (prerendered into
 * the shell); only the user menu reads the session, behind its own boundary.
 * It does not authorise anything: each page checks access itself, because a
 * layout does not stop its children from rendering.
 *
 * `navFor` adapts the links to the signed-in role (the till offers the panel
 * to whoever may enter it, D-036). It reads the session, so it streams inside
 * the same boundaries; `nav` stays the prerendered fallback and the links
 * shown when nobody is signed in.
 */
export function StaffShell({
  area,
  nav,
  navFor,
  children,
}: {
  area: string;
  nav: readonly NavItem[];
  navFor?: (role: Role) => readonly NavItem[];
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-full flex-1 flex-col bg-muted print:bg-transparent">
      <header className="sticky top-0 z-10 border-b border-border bg-background print:hidden">
        <div className="mx-auto flex max-w-6xl items-center gap-x-6 px-4 py-2">
          <Link href={nav[0]?.href ?? "/"} className="flex shrink-0 items-center gap-3 rounded-lg focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
            <AnimatedBrandLogo width={52} />
            <span className="hidden text-sm font-bold uppercase tracking-wide text-brand-brown-light sm:inline">{area}</span>
          </Link>
          {/* Phones get the drawer instead (Vibe Pack, D-032); from 640 px the links stay in the bar. */}
          <div className="hidden min-w-0 sm:block sm:flex-1">
            <Suspense fallback={<StaffNavLinks items={nav} pathname={null} />}>
              {navFor ? <RoleNav nav={nav} navFor={navFor} variant="bar" /> : <StaffNav items={nav} />}
            </Suspense>
          </div>
          <div className="ml-auto flex min-w-0 items-center gap-2">
            <Suspense fallback={<UserMenuSkeleton />}>
              <UserMenu />
            </Suspense>
            <Suspense fallback={<StaffDrawerLinks items={nav} pathname={null} />}>
              {navFor ? <RoleNav nav={nav} navFor={navFor} variant="drawer" /> : <StaffNavDrawer items={nav} />}
            </Suspense>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 print:max-w-none print:p-0">{children}</main>
    </div>
  );
}

/** The bar or drawer links for the signed-in role; `nav` when there is no session. */
async function RoleNav({
  nav,
  navFor,
  variant,
}: {
  nav: readonly NavItem[];
  navFor: (role: Role) => readonly NavItem[];
  variant: "bar" | "drawer";
}) {
  const user = await getSessionUser();
  const items = user ? navFor(user.role) : nav;
  return variant === "bar" ? <StaffNav items={items} /> : <StaffNavDrawer items={items} />;
}
