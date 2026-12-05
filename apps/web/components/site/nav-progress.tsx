"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

/** A link press that will take this tab to another page of the site. */
function leavesPage(event: MouseEvent): boolean {
  if (event.button !== 0) return false;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
    return false;
  const link =
    event.target instanceof Element ? event.target.closest("a[href]") : null;
  if (!(link instanceof HTMLAnchorElement)) return false;
  if (link.target && link.target !== "_self") return false;
  if (link.hasAttribute("download")) return false;
  const next = new URL(link.href, window.location.href);
  return (
    next.origin === window.location.origin &&
    next.pathname !== window.location.pathname
  );
}

/** A page that never arrives must not leave the line growing for ever. */
const GIVE_UP_MS = 10_000;

/**
 * The line that grows across the top of the window from the moment a link is
 * pressed until the next page is here, so a press is always answered at once
 * (Brand Book 2.0: loaders grow from the line). A page that is already
 * prefetched arrives before the line is drawn (it waits 120 ms), so fast
 * changes stay clean. Decoration only: the page's own busy state is what
 * assistive technology hears.
 */
export function NavProgress() {
  const pathname = usePathname();
  const [busy, setBusy] = useState(false);

  // The new page is here.
  useEffect(() => setBusy(false), [pathname]);

  useEffect(() => {
    const start = (event: MouseEvent) => {
      if (leavesPage(event)) setBusy(true);
    };
    const stop = () => setBusy(false);
    // Capture: a client navigation prevents the default before it bubbles.
    document.addEventListener("click", start, { capture: true });
    // Back from the browser's page cache: nothing is loading any more.
    window.addEventListener("pageshow", stop);
    return () => {
      document.removeEventListener("click", start, { capture: true });
      window.removeEventListener("pageshow", stop);
    };
  }, []);

  useEffect(() => {
    if (!busy) return;
    const timer = window.setTimeout(() => setBusy(false), GIVE_UP_MS);
    return () => window.clearTimeout(timer);
  }, [busy]);

  return (
    <div
      aria-hidden="true"
      className="site-navline"
      data-busy={busy ? "" : undefined}
    />
  );
}
