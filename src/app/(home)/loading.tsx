import { PublicPageLoading, HomeSkeleton } from "@/components/site/site-skeletons";

/** Shown while the home page loads (D-044): the page frame with the home's shape. */
export default function Loading() {
  return (
    <PublicPageLoading current="inicio">
      <HomeSkeleton />
    </PublicPageLoading>
  );
}
