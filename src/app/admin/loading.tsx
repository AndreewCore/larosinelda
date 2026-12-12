import { PageSkeleton } from "@/components/staff/page-skeleton";

/** Navigation fallback while the page and its session check load. */
export default function Loading() {
  return <PageSkeleton />;
}
