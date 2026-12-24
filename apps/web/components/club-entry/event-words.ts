import type { ClubEntryEvent } from "@duna/api";

/** "Sat, Jan 23 – Sun, Jan 24, 2027" in the venue's own time. */
export function eventDays(event: ClubEntryEvent): string {
  const format = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: event.timezone,
  });
  // Servers and browsers put different thin spaces around the dash.
  return format
    .formatRange(new Date(event.startsAt), new Date(event.endsAt))
    .replaceAll(/\s+/g, " ");
}

export const eventLine = (event: ClubEntryEvent): string =>
  [eventDays(event), event.venue].filter(Boolean).join(" · ");

/** "Wed, Jan 13, 12:00 AM", in the venue's own time. */
export const closesWords = (event: ClubEntryEvent): string =>
  new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: event.timezone,
  })
    .format(new Date(event.registrationClosesAt ?? event.startsAt))
    .replaceAll(/\s+/g, " ");
