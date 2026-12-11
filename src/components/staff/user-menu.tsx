import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { ROLE_LABEL } from "@/modules/auth/domain/roles";
import { getSessionUser } from "@/shared/auth/dal";
import { LogoutButton } from "./logout-button";

/** Signed-in user and logout. Reads the session, so it always renders behind <Suspense> (D-003). */
export async function UserMenu() {
  const user = await getSessionUser();
  if (!user) return null;
  return (
    <div className="flex items-center gap-3">
      <div className="hidden text-right sm:block">
        <p className="text-sm font-semibold leading-tight" data-testid="user-name">{user.name}</p>
        <Badge className="mt-0.5 bg-brand-yellow text-brand-brown">{ROLE_LABEL[user.role]}</Badge>
      </div>
      <LogoutButton />
    </div>
  );
}

/** Placeholder while the session is resolved. */
export function UserMenuSkeleton() {
  return (
    <div className="flex items-center gap-3" aria-hidden>
      <div className="hidden space-y-1 sm:block">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="ml-auto h-4 w-16" />
      </div>
      <Skeleton className="h-9 w-20" />
    </div>
  );
}
