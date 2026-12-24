/**
 * A local date and time as one value, `YYYY-MM-DDTHH:MM`, with no time zone:
 * the wall clock where the thing happens. The server adds the zone.
 */
import { isIsoDate, parseTime, type IsoDate, type IsoTime } from "./date-utils";

export type IsoDateTime = string;

export interface DateTimeDraft {
  date: IsoDate | null;
  time: IsoTime | null;
}

/** The two halves of a value. Anything that is not a real one is empty. */
export function splitDateTime(
  value: IsoDateTime | null | undefined,
): DateTimeDraft {
  const [date, time, ...rest] = (value ?? "").split("T");
  if (!date || !time || rest.length > 0) return { date: null, time: null };
  // Seconds, when a server sends them, are not something a person picks.
  const minutes = time.slice(0, 5);
  if (!isIsoDate(date) || parseTime(minutes) === null) {
    return { date: null, time: null };
  }
  return { date, time: minutes };
}

/** One value once both halves are there, else `null`: never a guessed time. */
export function joinDateTime({
  date,
  time,
}: DateTimeDraft): IsoDateTime | null {
  return date && time ? `${date}T${time}` : null;
}

/**
 * The slot to bring into view: the chosen time's, else the one at or after
 * `fallback`, so the list never opens at midnight.
 */
export function nearestSlot(
  slots: ReadonlyArray<IsoTime>,
  time: IsoTime | null,
  fallback: IsoTime = "09:00",
): IsoTime | null {
  const target = parseTime(time ?? fallback) ?? 0;
  return (
    slots.find((slot) => (parseTime(slot) ?? 0) >= target) ??
    slots.at(-1) ??
    null
  );
}
