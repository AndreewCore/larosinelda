import { CartaSkeleton, PublicPageLoading } from "@/components/site/site-skeletons";
import { containerClass } from "@/components/site/site-styles";
import { cn } from "@/lib/utils";

/** Shown while the menu loads (D-044): the page frame with the menu's shape. */
export default function Loading() {
  return (
    <PublicPageLoading current="carta" mainClassName={cn(containerClass, "pt-6 pb-20 sm:pt-8 sm:pb-24")}>
      <CartaSkeleton />
    </PublicPageLoading>
  );
}
