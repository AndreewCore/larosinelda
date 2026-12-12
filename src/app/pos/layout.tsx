import type { Metadata } from "next";
import { StaffShell } from "@/components/staff/staff-shell";
import { POS_NAV } from "@/components/staff/nav-items";
import { NOINDEX_ROBOTS } from "@/shared/seo";

// Repeated on the staff areas so they stay noindex even if the root policy changes one day (D-031).
export const metadata: Metadata = { robots: NOINDEX_ROBOTS };

/** Point-of-sale frame. Authorisation happens in each page through the DAL, not here. */
export default function PosLayout({ children }: LayoutProps<"/pos">) {
  return (
    <StaffShell area="Caja" nav={POS_NAV}>
      {children}
    </StaffShell>
  );
}
