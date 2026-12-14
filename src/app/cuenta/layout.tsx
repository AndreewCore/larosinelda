import type { Metadata } from "next";
import { StaffShell } from "@/components/staff/staff-shell";
import { adminNavFor } from "@/components/staff/nav-items";
import { NOINDEX_ROBOTS } from "@/shared/seo";

// Repeated on the staff areas so they stay noindex even if the root policy changes one day (D-031).
export const metadata: Metadata = { robots: NOINDEX_ROBOTS };

/**
 * «Mi cuenta» frame (D-043), for every role. The links are the role's own:
 * the panel's sections for whoever may enter it, the till's otherwise
 * (adminNavFor, D-042); none while the password is temporary.
 */
export default function AccountLayout({ children }: LayoutProps<"/cuenta">) {
  return (
    <StaffShell area="Mi cuenta" home="/cuenta" nav={[]} navFor={adminNavFor}>
      {children}
    </StaffShell>
  );
}
