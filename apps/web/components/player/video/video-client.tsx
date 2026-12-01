"use client";

/**
 * The client parts of the film pages: re-reading the page while a recording
 * is still uploading, finalising or being analysed (what is already there
 * stays readable), and the library's "could not load" state with Try again.
 */
import { Button, ErrorState } from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { startTransition, useEffect } from "react";

const CHECK_EVERY_MS = 20_000;

/** Checks again every 20 s while the tab is visible. */
export function VideoRefresh({ label }: { readonly label: string }) {
  const router = useRouter();
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "hidden" || !navigator.onLine) return;
      startTransition(() => router.refresh());
    }, CHECK_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [router]);
  return (
    <p className="vd-updating td-meta" role="status">
      {label}
    </p>
  );
}

export function LibraryUnavailable({
  message,
  reference,
}: {
  readonly message: string;
  readonly reference?: string;
}) {
  const router = useRouter();
  return (
    <section className="pp-state">
      <ErrorState
        action={
          <Button href="/app" variant="secondary">
            Back to home
          </Button>
        }
        message={message}
        onRetry={() => router.refresh()}
        reference={reference}
        title="Your video library isn't available"
      />
    </section>
  );
}
