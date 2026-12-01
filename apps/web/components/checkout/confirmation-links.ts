/**
 * Where a web confirmation's next step leads (pure): every `NextStep` from
 * `@duna/tideline-core/purchase-confirmation` has a page on the web, so no
 * confirmation ends without somewhere to go. Also the add-to-calendar file
 * and the directions link for a booking.
 */
import type { NextStep } from "@duna/tideline-core/purchase-confirmation";

export function nextStepHref(
  step: NextStep,
  club: {
    readonly slug: string;
    readonly catalog: readonly { readonly id: string; readonly slug: string }[];
  },
  /** The paid order, for choosing a lesson's time. */
  orderId?: string,
): string {
  const clubHref = `/clubs/${club.slug}`;
  const product = (itemId: string) => {
    const item = club.catalog.find((candidate) => candidate.id === itemId);
    return item ? `${clubHref}/products/${item.slug}` : clubHref;
  };
  switch (step.kind) {
    case "resume-purchase":
      return `${product(step.itemId)}/checkout`;
    case "open-item":
      return product(step.itemId);
    case "book-court":
      return `/venues/${step.venueId}`;
    case "pick-time":
      return (step.orderId ?? orderId)
        ? `/app/lessons/${step.orderId ?? orderId}`
        : "/app/play";
    case "booking":
      return "/app/play";
    case "club":
      return clubHref;
  }
}

const stamp = (iso: string) =>
  new Date(iso)
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
const escapeText = (value: string) =>
  value.replace(/([\\;,])/g, "\\$1").replace(/\r?\n/g, "\\n");

/** A one-event calendar file as a link: the browser hands it to the calendar. */
export function calendarHref(event: {
  readonly uid: string;
  readonly title: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly location?: string;
}): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Duna//Booking//EN",
    "BEGIN:VEVENT",
    `UID:${escapeText(event.uid)}@duna.coach`,
    `DTSTAMP:${stamp(event.startsAt)}`,
    `DTSTART:${stamp(event.startsAt)}`,
    `DTEND:${stamp(event.endsAt)}`,
    `SUMMARY:${escapeText(event.title)}`,
    ...(event.location ? [`LOCATION:${escapeText(event.location)}`] : []),
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return `data:text/calendar;charset=utf-8,${encodeURIComponent(lines.join("\r\n"))}`;
}

/** A maps link to a venue: coordinates when known, else its address. */
export function directionsHref(venue: {
  readonly name: string;
  readonly latitude?: number;
  readonly longitude?: number;
  readonly addressLine1?: string;
  readonly locality?: string;
}): string | undefined {
  const destination =
    venue.latitude !== undefined && venue.longitude !== undefined
      ? `${venue.latitude},${venue.longitude}`
      : venue.addressLine1
        ? [venue.name, venue.addressLine1, venue.locality]
            .filter(Boolean)
            .join(", ")
        : undefined;
  return destination
    ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`
    : undefined;
}
