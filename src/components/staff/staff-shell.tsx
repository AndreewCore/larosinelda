import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { AnimatedBrandLogo } from "@/components/brand/interaction/animated-logo";
import type { Role } from "@/modules/auth/domain/roles";
import { getSessionUser } from "@/shared/auth/dal";
import { SIDEBAR_BOOT_SCRIPT } from "./sidebar-state";
import { SidebarToggle } from "./sidebar-toggle";
import { StaffDrawerLinks, StaffNavDrawer, StaffSidebarLinks, StaffSidebarNav, type NavItem } from "./staff-nav";
import { UserMenu, UserMenuSkeleton } from "./user-menu";

const SIDEBAR_ID = "staff-sidebar";

/**
 * Frame shared by /admin and /pos (D-042): a left sidebar from 1024 px
 * (unfolded on desktops, folded to icons on landscape tablets, foldable), and
 * below that a minimal top bar whose ☰ opens the same links in a drawer. The
 * content takes the rest of the width with its own vertical scroll.
 *
 * The frame itself is static (prerendered into the shell); only the user menu
 * reads the session, behind its own boundary. It does not authorise anything:
 * each page checks access itself, because a layout does not stop its children
 * from rendering.
 *
 * `navFor` adapts the links to the signed-in role (the till offers the panel
 * to whoever may enter it, D-036; the panel shows its sections only to them,
 * D-042). It reads the session, so it streams inside the same boundaries;
 * `nav` is the prerendered fallback and the links shown when nobody is signed
 * in, so it must only hold links every role may see (empty for the panel).
 */
export function StaffShell({
  area,
  home,
  nav,
  navFor,
  children,
}: {
  area: string;
  /** Where the logo leads: the area's home. */
  home: string;
  nav: readonly NavItem[];
  navFor?: (role: Role) => readonly NavItem[];
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-full flex-1 bg-muted lg:h-svh lg:flex-none lg:overflow-hidden print:block print:h-auto print:overflow-visible print:bg-transparent">
      {/* Before the sidebar is parsed: a folded desktop sidebar must not flash unfolded on load. */}
      <script dangerouslySetInnerHTML={{ __html: SIDEBAR_BOOT_SCRIPT }} />
      <aside
        id={SIDEBAR_ID}
        aria-label="Barra lateral"
        data-testid="staff-sidebar"
        className="hidden w-64 shrink-0 flex-col gap-4 bg-sidebar px-3 py-4 text-sidebar-foreground motion-safe:transition-[width] lg:flex sidebar-collapsed:w-18 print:hidden"
      >
        <div className="flex items-center gap-2 sidebar-collapsed:flex-col">
          <HomeLink
            home={home}
            navFor={navFor}
            className="flex min-w-0 flex-1 items-center gap-2 rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-sidebar-ring sidebar-collapsed:flex-none"
          >
            <span className="flex shrink-0 rounded-xl bg-brand-white p-1">
              <AnimatedBrandLogo width={44} className="w-11 sidebar-collapsed:w-9" />
            </span>
            <span className="truncate font-heading text-sm font-bold sidebar-collapsed:sr-only">{area}</span>
          </HomeLink>
          <SidebarToggle controls={SIDEBAR_ID} />
        </div>
        <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 py-1">
          <Suspense fallback={<StaffSidebarLinks items={nav} pathname={null} />}>
            {navFor ? <RoleNav nav={nav} navFor={navFor} variant="sidebar" /> : <StaffSidebarNav items={nav} />}
          </Suspense>
        </div>
        <div className="border-t border-sidebar-border pt-4">
          <Suspense fallback={<UserMenuSkeleton variant="sidebar" />}>
            <UserMenu variant="sidebar" />
          </Suspense>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col print:block">
        <header className="sticky top-0 z-10 border-b border-border bg-background lg:hidden print:hidden">
          <div className="flex items-center gap-3 px-4 py-2">
            <HomeLink home={home} navFor={navFor} className="flex shrink-0 items-center gap-3 rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
              <AnimatedBrandLogo width={44} />
              <span className="hidden text-sm font-bold uppercase tracking-wide text-brand-brown-light sm:inline">{area}</span>
            </HomeLink>
            <div className="ml-auto flex min-w-0 items-center gap-2">
              <Suspense fallback={<UserMenuSkeleton variant="bar" />}>
                <UserMenu variant="bar" />
              </Suspense>
              <Suspense fallback={<StaffDrawerLinks items={nav} pathname={null} />}>
                {navFor ? <RoleNav nav={nav} navFor={navFor} variant="drawer" /> : <StaffNavDrawer items={nav} />}
              </Suspense>
            </div>
          </div>
        </header>
        <main className="min-h-0 min-w-0 flex-1 lg:overflow-y-auto print:overflow-visible">
          <div className="mx-auto w-full max-w-6xl px-4 py-6 print:max-w-none print:p-0">{children}</div>
        </main>
      </div>
    </div>
  );
}

type HomeLinkProps = {
  home: string;
  navFor?: (role: Role) => readonly NavItem[];
  className: string;
  children: ReactNode;
};

/**
 * The logo and area name, linking to the area's home. With `navFor` the
 * target is the role's first section (a cashier on /admin goes to the till,
 * D-042), so until the session is read the logo shows without a link: no
 * panel link ever reaches a role that may not enter it.
 */
function HomeLink({ home, navFor, className, children }: HomeLinkProps) {
  if (!navFor) {
    return (
      <Link href={home} className={className}>
        {children}
      </Link>
    );
  }
  return (
    <Suspense fallback={<div className={className}>{children}</div>}>
      <RoleHomeLink home={home} navFor={navFor} className={className}>
        {children}
      </RoleHomeLink>
    </Suspense>
  );
}

/** HomeLink once the session is known: the first section the role may use. */
async function RoleHomeLink({ home, navFor, className, children }: HomeLinkProps & { navFor: (role: Role) => readonly NavItem[] }) {
  const user = await getSessionUser();
  const href = user ? (navFor(user.role)[0]?.href ?? home) : home;
  return (
    <Link href={href} className={className}>
      {children}
    </Link>
  );
}

/** The sidebar or drawer links for the signed-in role; `nav` when there is no session. */
async function RoleNav({
  nav,
  navFor,
  variant,
}: {
  nav: readonly NavItem[];
  navFor: (role: Role) => readonly NavItem[];
  variant: "sidebar" | "drawer";
}) {
  const user = await getSessionUser();
  const items = user ? navFor(user.role) : nav;
  return variant === "sidebar" ? <StaffSidebarNav items={items} /> : <StaffNavDrawer items={items} />;
}
