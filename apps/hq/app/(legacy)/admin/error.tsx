"use client";

import { RouteError } from "@/components/observability/route-error";

/** Duna Admin's older tool pages: a failed page offers the way back. */
export default function LegacyAdminError({
  error,
  reset,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  reset: () => void;
  unstable_retry?: () => void;
}) {
  return (
    <RouteError
      boundary="hq.admin"
      error={error}
      homeHref="/admin"
      homeLabel="Back to Admin"
      retry={unstable_retry ?? reset}
      zone="hq"
    />
  );
}
