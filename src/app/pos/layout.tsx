import { StaffShell } from "@/components/staff/staff-shell";
import { POS_NAV } from "@/components/staff/nav-items";

/** Point-of-sale frame. Authorisation happens in each page through the DAL, not here. */
export default function PosLayout({ children }: LayoutProps<"/pos">) {
  return (
    <StaffShell area="Caja" nav={POS_NAV}>
      {children}
    </StaffShell>
  );
}
