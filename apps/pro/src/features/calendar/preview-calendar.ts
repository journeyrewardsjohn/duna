/**
 * The preview build's calendar (credential-free demo mode only): three
 * sessions after "now", so every part of the screen shows on a simulator.
 * Live builds never read this.
 */
import type { ProCalendarEntry } from "./calendar-types";

const HOUR = 60 * 60_000;

const SESSIONS = [
  {
    title: "Juniors summer training",
    kind: "open-play",
    venueName: "Manhattan Beach",
    coachName: "Coach Sam",
    participantCount: 18,
    capacity: 20,
  },
  {
    title: "Serve and receive lab",
    kind: "clinic",
    venueName: "Hermosa Beach",
    coachName: "Coach Alex",
    participantCount: 8,
    capacity: 8,
  },
  {
    title: "Evening open play",
    kind: "open-play",
    venueName: "Hermosa Beach",
    coachName: "Coach Alex",
    participantCount: 11,
    capacity: 16,
  },
] as const;

export function previewCalendarEntries(
  timezone: string,
  now: number,
): readonly ProCalendarEntry[] {
  const start = now - (now % HOUR);
  return SESSIONS.map((session, index) => {
    const startsAt = start + (index + 1) * 90 * 60_000;
    return {
      id: `preview-calendar-${index}`,
      sourceType: "session",
      title: session.title,
      startsAt: new Date(startsAt).toISOString(),
      endsAt: new Date(startsAt + HOUR).toISOString(),
      timezone,
      status: index === 0 ? "live" : "scheduled",
      kind: session.kind,
      venueName: session.venueName,
      courtName: `Court ${index + 1}`,
      coachName: session.coachName,
      participantCount: session.participantCount,
      capacity: session.capacity,
      // The server's own colour for an entry; this screen does not draw it.
      color: "transparent",
      draggable: true,
      attendees: [],
      equipment: [],
    } satisfies ProCalendarEntry;
  });
}
