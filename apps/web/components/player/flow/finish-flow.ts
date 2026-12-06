/**
 * Where a finished flow lands on the web (owner direction, 6 December 2026).
 * Once a booking is confirmed or a purchase is made, leaving its
 * confirmation takes the checkout's place in the browser's history, so Back
 * from the booking, the event or the plans never returns into the checkout.
 *
 * Pure: `finishFlowTarget` decides whether a link out of a confirmation is
 * one that leaves the flow. `FinishFlow` (finish-flow-links.tsx) applies it.
 */

export interface FlowLink {
  readonly href: string;
  readonly target?: string | null;
  readonly download?: boolean;
}

/**
 * The address to replace the checkout with, or undefined when the link is
 * not a way out of the flow: a new tab, a file (the calendar), another site
 * or a place on this same page.
 */
export function finishFlowTarget(
  link: FlowLink,
  current: string,
): string | undefined {
  if (link.download || (link.target && link.target !== "_self")) return;
  let to: URL;
  let from: URL;
  try {
    from = new URL(current);
    to = new URL(link.href, from);
  } catch {
    return;
  }
  if (to.origin !== from.origin) return;
  if (to.pathname === from.pathname && to.search === from.search) return;
  return to.href;
}

/** Leave a finished flow for `href`: it takes this page's place in history. */
export function finishFlowTo(href: string) {
  window.location.replace(href);
}
