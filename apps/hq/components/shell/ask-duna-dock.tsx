"use client";

import { lazy, Suspense, useState, type ComponentProps } from "react";
import type { AskDunaPanel } from "./ask-duna-panel";

/**
 * Ask Duna's code (the conversation, its markdown renderer and the agent
 * client: the largest client code in HQ) is fetched when someone reaches
 * for Ask Duna, not with every page. `preloadAskDuna` starts the fetch on
 * intent (pointer over the button, focus, the keyboard shortcut) so the
 * panel is usually ready by the time it opens.
 */
const loadPanel = () => import("./ask-duna-panel");

export function preloadAskDuna(): void {
  void loadPanel().catch(() => {
    // A failed fetch is retried by the next open; nothing to report here.
  });
}

const LazyPanel = lazy(() =>
  loadPanel().then((module) => ({ default: module.AskDunaPanel })),
);

/** The closed panel before its code is needed: the button's target. */
function AskDunaPlaceholder() {
  return (
    <aside aria-label="Ask Duna" className="hqs-ask" hidden id="hqs-ask" />
  );
}

/**
 * The docked Ask Duna panel, loaded on first use. Once opened it stays
 * mounted, so a draft or a running answer survives closing it and moving
 * between pages (the panel's own rule).
 */
export function AskDunaDock(props: ComponentProps<typeof AskDunaPanel>) {
  const [wanted, setWanted] = useState(props.open);
  if (props.open && !wanted) setWanted(true);
  if (!wanted) return <AskDunaPlaceholder />;
  return (
    <Suspense fallback={<AskDunaPlaceholder />}>
      <LazyPanel {...props} />
    </Suspense>
  );
}
