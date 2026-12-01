"use client";

import { createContext, useContext, type ReactNode } from "react";
import { CorrectedMark } from "./desk-scoring";

/**
 * What an open event's lists need from Duna Live (H-LIVE-2): which matches
 * were corrected (for the small mark wherever a match is shown) and whether
 * "Correct result" goes through the server's correction preview. The demo
 * club's schedule and brackets are HQ fixtures that Duna Live does not
 * know, so there it does not; its desk does.
 */
export interface LiveEventValue {
  readonly corrected: Readonly<
    Record<string, { readonly at: string; readonly afterPlay: boolean }>
  >;
  readonly corrections: boolean;
  readonly timeZone: string;
}

const none: LiveEventValue = {
  corrected: {},
  corrections: false,
  timeZone: "UTC",
};

const LiveEventContext = createContext<LiveEventValue>(none);

export function LiveEventProvider({
  value,
  children,
}: {
  readonly value: LiveEventValue;
  readonly children: ReactNode;
}) {
  return (
    <LiveEventContext.Provider value={value}>
      {children}
    </LiveEventContext.Provider>
  );
}

export const useLiveEvent = () => useContext(LiveEventContext);

/** The "corrected" mark for a match, when it was corrected. */
export function MatchCorrectedMark({ matchId }: { readonly matchId: string }) {
  const live = useLiveEvent();
  const corrected = live.corrected[matchId];
  return corrected ? (
    <CorrectedMark corrected={corrected} timeZone={live.timeZone} />
  ) : null;
}
