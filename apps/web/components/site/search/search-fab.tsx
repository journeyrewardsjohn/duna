"use client";

import { FloatingAction, Icon } from "@duna/ui/tideline";
import type { MouseEvent } from "react";
import { OPEN_SEARCH_EVENT } from "./search-card";

/**
 * The home page's floating action on phones: "Find a game". It is a link to
 * discovery in the server's HTML; once the search has hydrated it opens the
 * search sheet instead. It sits outside the hero's glass dock (a blurred
 * pane would become the containing block of a fixed child).
 */
export function SearchFab() {
  const open = (event: MouseEvent) => {
    const asked = new Event(OPEN_SEARCH_EVENT, { cancelable: true });
    // The search answers by cancelling the event; with no answer, follow
    // the link.
    if (!window.dispatchEvent(asked)) event.preventDefault();
  };
  return (
    <FloatingAction
      className="site-fab"
      href="/discover"
      icon={<Icon name="search" />}
      label="Find a game"
      onClick={open}
    />
  );
}
