import { demoId } from "@duna/core/demo/ids";
import { demoEventIds } from "./events-demo";

/**
 * Where the demo club's events find their Duna Live day (H-LIVE-2). HQ's
 * demo events are HQ fixtures; Duna Live answers in demo mode from its own
 * demo events (packages/api/src/services/live/demo-day.ts and
 * demo-classic.ts). The demo club's live event opens the tournament day in
 * play ("Golden Hour Open": scorekeepers on two courts, a corrected result,
 * a members-only division with prize money, a junior division) and its
 * finished event opens the one that is over and confirmed ("Golden Hour
 * Classic": final placings and prize awards).
 */
export const liveDemoDay = {
  sessionId: demoId("live", 1001),
  slug: "golden-hour-open",
} as const;

export const liveDemoClassic = {
  sessionId: demoId("live", 2001),
  slug: "golden-hour-classic",
} as const;

/** The Duna Live demo event behind one of HQ's demo events, if it has one. */
export function demoLiveEvent(
  sessionId: string,
): { readonly sessionId: string; readonly slug: string } | undefined {
  if (sessionId === demoEventIds.live) return liveDemoDay;
  if (sessionId === demoEventIds.finished) return liveDemoClassic;
  return undefined;
}
