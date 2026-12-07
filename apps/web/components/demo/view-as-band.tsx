"use client";

import { VIEW_AS_REFRESH_MESSAGE } from "@duna/api/demo-view-as-cookie";
import { Icon } from "@duna/ui/icons";
import { Button } from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { DUNA_HQ_URL } from "@/lib/site-urls";

export const VIEW_AS_EXIT_PATH = "/api/demo/view-as/exit";

const hqOrigin = new URL(DUNA_HQ_URL).origin;

/**
 * "Viewing as Sam (demo)": on every Player screen while a real HQ user views
 * duna.coach as one of their demo club's sample people. Inside HQ's phone
 * preview it also listens for HQ's refresh message (only from the HQ origin,
 * only from the parent frame) and re-reads the page, so a change made in HQ
 * shows on the phone.
 */
export function ViewAsBand({ firstName }: { readonly firstName: string }) {
  const router = useRouter();
  useEffect(() => {
    if (window.parent === window) return;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== hqOrigin || event.source !== window.parent) return;
      const data = event.data as { readonly type?: unknown } | null;
      if (data?.type === VIEW_AS_REFRESH_MESSAGE) router.refresh();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [router]);
  return (
    <div className="aps-viewas" role="status">
      <Icon name="eye" size="control" />
      <p className="aps-viewas__text">
        <strong>Viewing as {firstName} (demo)</strong>{" "}
        <span>Sample data. Nothing is sent or charged.</span>
      </p>
      <Button href={VIEW_AS_EXIT_PATH} size="sm" variant="light">
        Exit
      </Button>
    </div>
  );
}
