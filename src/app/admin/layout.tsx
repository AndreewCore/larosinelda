import type { Metadata } from "next";
import { StaffShell } from "@/components/staff/staff-shell";
import { ADMIN_NAV } from "@/components/staff/nav-items";
import { NOINDEX_ROBOTS } from "@/shared/seo";

// Repeated on the staff areas so they stay noindex even if the root policy changes one day (D-031).
export const metadata: Metadata = { robots: NOINDEX_ROBOTS };

/** Admin frame. Authorisation happens in each page through the DAL, not here. */
export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <StaffShell area="Administración" nav={ADMIN_NAV}>
      {children}
    </StaffShell>
  );
}
