/**
 * Small formatting helpers shared by the public player, match, live and
 * watch pages. Dates are read in UTC, as the server records them.
 */

export function formatDay(value: string, compact = false): string {
  return new Intl.DateTimeFormat("en-US", {
    month: compact ? "short" : "long",
    day: "numeric",
    year: compact ? undefined : "numeric",
    timeZone: "UTC",
  }).format(new Date(value));
}

export function formatFullDay(value: string): string {
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "full",
    timeZone: "UTC",
  }).format(new Date(value));
}

/** "Mar 4–7", or "Schedule coming soon" when the server has no dates. */
export function formatSpan(startsOn?: string, endsOn?: string): string {
  if (!startsOn) return "Schedule coming soon";
  const starts = formatDay(`${startsOn}T12:00:00Z`, true);
  if (!endsOn || endsOn === startsOn) return starts;
  return `${starts}–${formatDay(`${endsOn}T12:00:00Z`, true)}`;
}

/** A rating change with its sign: "+0.12", "−0.04", "0.00". */
export function signed(value: number, digits = 2): string {
  if (Math.abs(value) < 0.5 * 10 ** -digits) return (0).toFixed(digits);
  return `${value > 0 ? "+" : "−"}${Math.abs(value).toFixed(digits)}`;
}

/** Set scores as "21–17 · 19–21". */
export function setLine(
  sets: readonly { readonly a: number; readonly b: number }[],
): string {
  return sets.map((set) => `${set.a}–${set.b}`).join(" · ");
}

/** A source link only when it is a web address and not the old rating site. */
export function publicSourceUrl(value?: string): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") &&
      !/(^|\.)sandrating\.com$/i.test(url.hostname)
      ? url.toString()
      : undefined;
  } catch {
    return undefined;
  }
}

export function minutesLabel(seconds: number | undefined): string {
  if (!seconds) return "Recording";
  const hours = Math.floor(seconds / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  if (hours > 0) return `${hours} h ${minutes} min`;
  return `${Math.max(1, minutes)} min`;
}
