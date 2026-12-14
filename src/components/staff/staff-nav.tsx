"use client";

import {
  BadgePercent,
  ChefHat,
  Boxes,
  Globe,
  IceCreamCone,
  LayoutDashboard,
  ReceiptText,
  Settings,
  Store,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Tooltip } from "radix-ui";
import type { ReactNode } from "react";
import { drawerLinkClass } from "@/components/brand/interaction/drawer-styles";
import { NavDrawer } from "@/components/brand/interaction/nav-drawer";
import { cn } from "@/lib/utils";
import { useSidebarCollapsed } from "./sidebar-state";

/** Icons of the staff sections, by name: the items cross from server to client, so they carry no component. */
const NAV_ICONS = {
  panel: LayoutDashboard,
  catalog: IceCreamCone,
  inventory: Boxes,
  invoices: ReceiptText,
  site: Globe,
  promotions: BadgePercent,
  settings: Settings,
  till: Store,
  users: UsersRound,
  kitchen: ChefHat,
} satisfies Record<string, LucideIcon>;

export type NavIconName = keyof typeof NAV_ICONS;

/** `exact`: highlight only on that path, not its sub-pages (the area home). */
export type NavItem = { href: string; label: string; icon: NavIconName; exact?: boolean };

/** Whether `item` is the section of `pathname` (its page or, unless exact, any page below it). */
export function isActiveItem(item: NavItem, pathname: string): boolean {
  return pathname === item.href || (!item.exact && pathname.startsWith(`${item.href}/`));
}

/** Section links of the sidebar with the current section highlighted. */
export function StaffSidebarNav({ items }: { items: readonly NavItem[] }) {
  return <StaffSidebarLinks items={items} pathname={usePathname()} />;
}

/**
 * The sidebar's links, one per row: icon and name, or only the icon when the
 * bar is folded; the name then stays as the accessible name (sr-only) and
 * shows as a tooltip on pointer or keyboard focus. With `pathname` null
 * nothing is highlighted: that is the prerendered fallback, because on
 * dynamic routes (/admin/catalogo/[id]) the path is request data and
 * usePathname() must wait behind <Suspense>.
 */
export function StaffSidebarLinks({ items, pathname }: { items: readonly NavItem[]; pathname: string | null }) {
  const collapsed = useSidebarCollapsed();
  return (
    <nav aria-label="Secciones" data-testid="staff-sidebar-nav">
      <Tooltip.Provider delayDuration={150}>
        <ul className="flex flex-col gap-1">
          {items.map((item) => {
            const active = pathname !== null && isActiveItem(item, pathname);
            const Icon = NAV_ICONS[item.icon];
            const link = (
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-11 items-center gap-3 rounded-xl px-3 font-heading text-base font-bold whitespace-nowrap transition-colors",
                  "outline-none focus-visible:ring-3 focus-visible:ring-sidebar-ring",
                  "sidebar-collapsed:justify-center sidebar-collapsed:px-0",
                  active
                    ? "bg-sidebar-primary text-sidebar-primary-foreground"
                    : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                )}
              >
                <Icon className="size-5 shrink-0" aria-hidden />
                <span className="truncate sidebar-collapsed:sr-only">{item.label}</span>
              </Link>
            );
            return <li key={item.href}>{collapsed ? <SidebarTooltip label={item.label}>{link}</SidebarTooltip> : link}</li>;
          })}
        </ul>
      </Tooltip.Provider>
    </nav>
  );
}

/**
 * The name of a folded section, to the right of its icon. Decorative for
 * assistive technology: the link already carries the same name.
 */
function SidebarTooltip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          side="right"
          sideOffset={10}
          aria-hidden
          className="z-50 rounded-lg bg-brand-brown px-3 py-1.5 font-heading text-sm font-bold text-brand-white shadow-md"
          data-testid="staff-sidebar-tooltip"
        >
          {label}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

/** The section links in the drawer of phones and portrait tablets, one per row. */
export function StaffDrawerLinks({ items, pathname }: { items: readonly NavItem[]; pathname: string | null }) {
  return (
    <NavDrawer title="Menú" side="left" triggerClassName="lg:hidden">
      <nav aria-label="Secciones">
        <ul className="flex flex-col gap-1">
          {items.map((item) => {
            const active = pathname !== null && isActiveItem(item, pathname);
            const Icon = NAV_ICONS[item.icon];
            return (
              <li key={item.href}>
                <Link href={item.href} aria-current={active ? "page" : undefined} className={cn(drawerLinkClass(active), "gap-3")}>
                  <Icon className="size-5 shrink-0" aria-hidden />
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </NavDrawer>
  );
}

/** Drawer navigation with the current section highlighted. */
export function StaffNavDrawer({ items }: { items: readonly NavItem[] }) {
  return <StaffDrawerLinks items={items} pathname={usePathname()} />;
}
