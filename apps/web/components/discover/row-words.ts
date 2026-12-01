/**
 * What a result row shows beside its words, shared by the search list and
 * the venue page (server and client alike): the photograph a session
 * stands on, and its start time taken apart so the clock can be the
 * largest thing in the row.
 */
import type { ResultKind, ResultRow } from "./results";

/** The library photograph that stands in when a listing has none of its own. */
const LIBRARY = "/media/event-library/duna-event-";
const LIBRARY_BY_KIND: Partial<Record<ResultKind, string>> = {
  open: "golden-hour-pickup",
  clinic: "elite-clinic",
  league: "night-league",
  tournament: "sunrise-tournament",
  event: "coed-social",
  pro: "oceanfront-finals",
};

/** A session's photograph: its own upload, else the library's by kind. */
export function rowArt(row: Pick<ResultRow, "imageUrl" | "kind">) {
  if (row.imageUrl) return row.imageUrl;
  const name = LIBRARY_BY_KIND[row.kind];
  return name ? `${LIBRARY}${name}.webp` : undefined;
}

/** "5:30 PM" → the clock and its half of the day, apart. */
export function splitClock(words: string) {
  const match = /^(\d{1,2}:\d{2})\s*([AP]M)$/i.exec(words.trim());
  return match
    ? { clock: match[1]!, meridiem: match[2]!.toUpperCase() }
    : { clock: words.trim(), meridiem: "" };
}

function minutesOf(words: string) {
  const { clock, meridiem } = splitClock(words);
  const [hours, minutes] = clock.split(":").map(Number);
  if (hours === undefined || minutes === undefined || !meridiem) return null;
  return ((hours % 12) + (meridiem === "PM" ? 12 : 0)) * 60 + minutes;
}

/** "90 min", "2 h", "2 h 30 min" from "5:30 PM" and "7:00 PM". */
export function lengthWords(from: string, to: string) {
  const start = minutesOf(from);
  const end = minutesOf(to);
  if (start === null || end === null || end <= start) return null;
  const total = end - start;
  if (total < 120 && total % 60 !== 0) return `${total} min`;
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

/** "Thu" from the game's local date. */
export function weekdayWords(localDate: string | undefined) {
  if (!localDate) return "";
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    timeZone: "UTC",
  }).format(new Date(`${localDate}T12:00:00Z`));
}
