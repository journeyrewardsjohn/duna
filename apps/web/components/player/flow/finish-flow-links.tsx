"use client";

import { useRouter } from "next/navigation";
import type { MouseEvent, ReactNode } from "react";
import { finishFlowTarget } from "./finish-flow";

/**
 * Wraps the actions of a confirmation. A link inside it that leaves the
 * flow replaces the checkout in the browser's history (see finish-flow.ts);
 * every other link, and every modified click, behaves as it always does.
 * Adds no box of its own.
 */
export function FinishFlow({ children }: { readonly children: ReactNode }) {
  const router = useRouter();
  const onClick = (event: MouseEvent<HTMLDivElement>) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    const anchor = (event.target as Element).closest?.("a[href]");
    if (!(anchor instanceof HTMLAnchorElement)) return;
    const to = finishFlowTarget(
      {
        href: anchor.getAttribute("href") ?? "",
        target: anchor.getAttribute("target"),
        download: anchor.hasAttribute("download"),
      },
      window.location.href,
    );
    if (!to) return;
    event.preventDefault();
    // In-app navigation, not a document load: it is quicker, and a document
    // load could be left waiting behind the confirmation's own refresh.
    const url = new URL(to);
    router.replace(url.pathname + url.search + url.hash);
  };
  return (
    <div
      data-finish-flow
      onClickCapture={onClick}
      style={{ display: "contents" }}
    >
      {children}
    </div>
  );
}
