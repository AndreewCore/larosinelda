"use client";

import { SegmentError } from "@/components/staff/segment-error";

/** Error boundary of the segment (Next 16.5 passes `retry`). */
export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  return <SegmentError error={error} retry={retry} />;
}
