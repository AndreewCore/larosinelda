"use client";

import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { toggleSidebar, useRestoreSidebar, useSidebarCollapsed } from "./sidebar-state";

/**
 * Folds the sidebar to icons and back (D-042). The width itself follows the
 * <html> attributes in CSS; this button only flips them, and reports the
 * state through aria-expanded once the width is known on the client.
 */
export function SidebarToggle({ controls }: { controls: string }) {
  useRestoreSidebar();
  const collapsed = useSidebarCollapsed();
  const label = collapsed === null ? "Plegar o desplegar el menú" : collapsed ? "Desplegar el menú" : "Plegar el menú";
  const Icon = collapsed ? PanelLeftOpen : PanelLeftClose;
  return (
    <button
      type="button"
      onClick={toggleSidebar}
      aria-controls={controls}
      aria-expanded={collapsed === null ? undefined : !collapsed}
      title={label}
      data-testid="staff-sidebar-toggle"
      className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl text-sidebar-foreground outline-none hover:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-sidebar-ring"
    >
      <Icon className="size-5" aria-hidden />
      <span className="sr-only">{label}</span>
    </button>
  );
}
