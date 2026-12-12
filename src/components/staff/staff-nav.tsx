"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { drawerLinkClass } from "@/components/brand/interaction/drawer-styles";
import { NavDrawer } from "@/components/brand/interaction/nav-drawer";
import { cn } from "@/lib/utils";

/** `exact`: highlight only on that path, not its sub-pages (the area home). */
export type NavItem = { href: string; label: string; exact?: boolean };

/** Whether `item` is the section of `pathname` (its page or, unless exact, any page below it). */
export function isActiveItem(item: NavItem, pathname: string): boolean {
  return pathname === item.href || (!item.exact && pathname.startsWith(`${item.href}/`));
}

/** Section links of a staff area; the current section is highlighted in yellow with brown text. */
export function StaffNav({ items }: { items: readonly NavItem[] }) {
  return <StaffNavLinks items={items} pathname={usePathname()} />;
}

/**
 * The links themselves. With `pathname` null nothing is highlighted: that is
 * the prerendered fallback, because on dynamic routes (/admin/catalogo/[id])
 * the path is request data and usePathname() must wait behind <Suspense>.
 */
export function StaffNavLinks({ items, pathname }: { items: readonly NavItem[]; pathname: string | null }) {
  return (
    <nav aria-label="Secciones" className="-mx-1 flex gap-1 overflow-x-auto px-1">
      {items.map((item) => {
        const active = pathname !== null && isActiveItem(item, pathname);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "rounded-full px-4 py-2 text-sm font-semibold whitespace-nowrap transition-colors",
              "focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
              active ? "bg-brand-yellow text-brand-brown" : "text-brand-brown hover:bg-muted",
            )}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** The section links inside the phone drawer, one per row. */
export function StaffDrawerLinks({ items, pathname }: { items: readonly NavItem[]; pathname: string | null }) {
  return (
    <NavDrawer title="Menú" triggerClassName="sm:hidden">
      <nav aria-label="Secciones">
        <ul className="flex flex-col gap-1">
          {items.map((item) => {
            const active = pathname !== null && isActiveItem(item, pathname);
            return (
              <li key={item.href}>
                <Link href={item.href} aria-current={active ? "page" : undefined} className={drawerLinkClass(active)}>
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

/** Phone navigation of a staff area: the drawer with the current section highlighted. */
export function StaffNavDrawer({ items }: { items: readonly NavItem[] }) {
  return <StaffDrawerLinks items={items} pathname={usePathname()} />;
}
