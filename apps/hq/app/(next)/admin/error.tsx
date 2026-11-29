"use client";

import { useErrorReference } from "@duna/observability/react";
import { Button, ErrorState } from "@duna/ui/tideline";

/**
 * A Duna Admin page failed: the kit's ErrorState with the reference,
 * reported once through @duna/observability; the areas stay usable.
 */
export default function AdminError({
  error,
  reset,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  reset: () => void;
  unstable_retry?: () => void;
}) {
  const reference = useErrorReference(error, "hq.admin");
  return (
    <div className="adm-state">
      <ErrorState
        action={
          <Button href="/admin" variant="ghost">
            Back to Admin
          </Button>
        }
        message="Something went wrong on our side. Try again. If it keeps happening, quote the reference below."
        onRetry={unstable_retry ?? reset}
        reference={reference}
        title="This page didn't load"
      />
    </div>
  );
}
