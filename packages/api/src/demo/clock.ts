import { venueWallTimeToUtc } from "../court-checkout";

/** The demo club's zone: every seeded time is a wall time here. */
export const DEMO_TIMEZONE = "America/Los_Angeles";

export function wallTime(instant: Date, timezone = DEMO_TIMEZONE): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}`;
}

export interface DemoMoment {
  /** "2026-12-06T18:00", the club's wall time. */
  readonly local: string;
  readonly at: Date;
}

/**
 * Every date in a demo club is relative to the moment it is seeded: "three
 * days ago at 18:00", "today at 9:30". `day(-3, 18)` is that wall time.
 */
export class DemoClock {
  readonly today: string;
  constructor(
    readonly now: Date,
    readonly timezone: string = DEMO_TIMEZONE,
  ) {
    this.today = wallTime(now, timezone).slice(0, 10);
  }

  day(offsetDays: number, hour: number, minute = 0): DemoMoment {
    const [year, month, date] = this.today.split("-").map(Number) as [
      number,
      number,
      number,
    ];
    const calendar = new Date(Date.UTC(year, month - 1, date + offsetDays));
    const local = `${calendar.toISOString().slice(0, 10)}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
    return { local, at: venueWallTimeToUtc(local, this.timezone) };
  }

  /** `minutes` from now (negative: ago), on a five-minute boundary. */
  offset(minutes: number): DemoMoment {
    const at = new Date(
      Math.floor((this.now.getTime() + minutes * 60_000) / 300_000) * 300_000,
    );
    return { local: wallTime(at, this.timezone), at };
  }

  /** A birth date `years` old today (and `days` past the birthday). */
  birthDate(years: number, days = 40): string {
    const [year, month, date] = this.today.split("-").map(Number) as [
      number,
      number,
      number,
    ];
    return new Date(Date.UTC(year - years, month - 1, date - days))
      .toISOString()
      .slice(0, 10);
  }
}
