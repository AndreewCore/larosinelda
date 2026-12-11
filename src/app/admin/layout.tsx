import { StaffShell } from "@/components/staff/staff-shell";
import { ADMIN_NAV } from "@/components/staff/nav-items";

/** Admin frame. Authorisation happens in each page through the DAL, not here. */
export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <StaffShell area="Administración" nav={ADMIN_NAV}>
      {children}
    </StaffShell>
  );
}
