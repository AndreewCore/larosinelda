import type { Metadata } from "next";
import { StaffShell } from "@/components/staff/staff-shell";
import { adminAreaFor, adminNavFor } from "@/components/staff/nav-items";
import { NOINDEX_ROBOTS } from "@/shared/seo";

// Repeated on the staff areas so they stay noindex even if the root policy changes one day (D-031).
export const metadata: Metadata = { robots: NOINDEX_ROBOTS };

/**
 * Admin frame. Authorisation happens in each page through the DAL, not here.
 * The links follow the session's role: a cashier who opens /admin by hand
 * sees the till's links, never the panel's sections (D-042). Until the
 * session is read no section is shown, so no admin link flashes; the frame's
 * name follows the role too (D-043).
 */
export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <StaffShell area="Administración" areaFor={adminAreaFor} home="/admin" nav={[]} navFor={adminNavFor}>
      {children}
    </StaffShell>
  );
}
