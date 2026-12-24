/**
 * How often the AVP crons really pull. The crons fire every few minutes, but
 * upstream is only called while an AVP event is live (more live results are
 * worth it), and otherwise at most once a day. Pure decision logic lives here
 * so it is cheap to test; the database reads live in `avp-gate.ts`.
 */

/** Days after an event's end date during which it still counts as live. */
export const AVP_LIVE_GRACE_DAYS = 1;
/** Idle runs wait this long after the last successful full-season pull. */
export const AVP_IDLE_MIN_INTERVAL_MS = 23 * 60 * 60 * 1_000;

export interface AvpEventWindow {
  readonly externalEventId: string;
  readonly startsOn?: string | null;
  readonly endsOn?: string | null;
}

export type AvpRunDecision =
  | {
      readonly run: true;
      /** "live" pulls only the live events; "season" pulls the whole season. */
      readonly scope: "live" | "season";
      readonly liveEventIds: readonly string[];
      readonly reason: string;
    }
  | { readonly run: false; readonly reason: string };

function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function liveAvpEventIds(
  events: readonly AvpEventWindow[],
  now: Date,
  graceDays = AVP_LIVE_GRACE_DAYS,
): readonly string[] {
  const today = now.toISOString().slice(0, 10);
  return events.flatMap((event) => {
    const startsOn = event.startsOn?.slice(0, 10);
    if (!startsOn) return [];
    const endsOn = event.endsOn?.slice(0, 10) || startsOn;
    return startsOn <= today && today <= addDays(endsOn, graceDays)
      ? [event.externalEventId]
      : [];
  });
}

/**
 * `lastFullSuccessAt` is the start of the last succeeded or partial
 * full-season run for the source. Live-only runs do not reset the daily
 * clock, so a live event still gets one whole-season refresh a day.
 */
export function decideAvpRun(input: {
  readonly events: readonly AvpEventWindow[];
  readonly lastFullSuccessAt?: Date | null;
  readonly now: Date;
}): AvpRunDecision {
  const dailyDue =
    !input.lastFullSuccessAt ||
    input.now.getTime() - input.lastFullSuccessAt.getTime() >
      AVP_IDLE_MIN_INTERVAL_MS;
  const liveEventIds = liveAvpEventIds(input.events, input.now);
  if (liveEventIds.length > 0) {
    return dailyDue
      ? {
          run: true,
          scope: "season",
          liveEventIds,
          reason: "live event and the daily full-season refresh is due",
        }
      : {
          run: true,
          scope: "live",
          liveEventIds,
          reason: "live event",
        };
  }
  return dailyDue
    ? {
        run: true,
        scope: "season",
        liveEventIds: [],
        reason: "no live event; daily refresh is due",
      }
    : {
        run: false,
        reason:
          "No AVP event is live and the last full refresh is under 23 hours old.",
      };
}

/** `avp-tournament:<EventId>:<gender>` to the numeric upstream EventId. */
export function avpTournamentEventNumber(
  externalEventId: string,
): number | undefined {
  const match = /^avp-tournament:(\d+):/.exec(externalEventId);
  return match ? Number.parseInt(match[1]!, 10) : undefined;
}
