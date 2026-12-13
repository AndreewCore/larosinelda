import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { ROLE_LABEL } from "@/modules/auth/domain/roles";
import { getSessionUser } from "@/shared/auth/dal";
import { LogoutButton } from "./logout-button";

/** Up to two initials of `name`, for the folded sidebar. */
function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]!.toUpperCase())
    .join("");
}

/**
 * Signed-in user and logout. Reads the session, so it always renders behind
 * <Suspense> (D-003). Name and role stay visible at every width: the cashier
 * must always see whose shift the till is on.
 * - `sidebar`: foot of the sidebar (D-042). Folded, the initials stand in for
 *   the name, which stays for assistive technology, and «Salir» is its icon.
 * - `bar`: the top bar of phones and portrait tablets, next to the ☰.
 */
export async function UserMenu({ variant }: { variant: "sidebar" | "bar" }) {
  const user = await getSessionUser();
  if (!user) return null;
  const role = ROLE_LABEL[user.role];

  if (variant === "sidebar") {
    return (
      <div className="flex flex-col gap-3">
        <div className="flex min-w-0 items-center gap-3 sidebar-collapsed:justify-center">
          <span
            aria-hidden
            title={`${user.name} · ${role}`}
            className="hidden size-10 shrink-0 items-center justify-center rounded-full bg-sidebar-primary font-heading text-sm font-bold text-sidebar-primary-foreground sidebar-collapsed:flex"
          >
            {initials(user.name)}
          </span>
          <div className="min-w-0 sidebar-collapsed:sr-only">
            <p className="truncate text-sm font-semibold leading-tight" data-testid="user-name">{user.name}</p>
            <Badge className="mt-1 bg-sidebar-primary text-sidebar-primary-foreground" data-testid="user-role">{role}</Badge>
          </div>
        </div>
        <LogoutButton className="w-full text-brand-brown" labelClassName="sidebar-collapsed:sr-only" />
      </div>
    );
  }

  return (
    <div className="flex min-w-0 items-center gap-3">
      <div className="min-w-0 text-right">
        <p className="max-w-32 truncate text-sm font-semibold leading-tight sm:max-w-48" data-testid="user-name">{user.name}</p>
        <Badge className="mt-0.5 bg-brand-yellow text-brand-brown" data-testid="user-role">{role}</Badge>
      </div>
      <LogoutButton />
    </div>
  );
}

/** Placeholder while the session is resolved. */
export function UserMenuSkeleton({ variant }: { variant: "sidebar" | "bar" }) {
  if (variant === "bar") {
    return (
      <div className="flex items-center gap-3" aria-hidden>
        <div className="space-y-1">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="ml-auto h-4 w-16" />
        </div>
        <Skeleton className="h-9 w-20" />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3" aria-hidden>
      <Skeleton className="h-10 w-full bg-sidebar-accent" />
      <Skeleton className="h-9 w-full bg-sidebar-accent" />
    </div>
  );
}
