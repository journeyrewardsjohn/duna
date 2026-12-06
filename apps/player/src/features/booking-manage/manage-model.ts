/**
 * Managing a booking (M-TOUR): the booking's shape and the words and
 * numbers the sheet shows for it. Pure: no React, no network.
 */
import type { ShareableBookingDetails } from "../../../booking-share-message";

export type ManagedBooking = {
  readonly id: string;
  readonly source?: "registration" | "pickup" | "court";
  readonly sessionId?: string;
  readonly sessionSlug?: string;
  readonly title: string;
  readonly kind: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly venueName: string;
  readonly venueId?: string;
  readonly venueTimezone?: string;
  readonly organization?: {
    readonly id: string;
    readonly name: string;
    readonly slug: string;
  };
  readonly location?: {
    readonly label: string;
    readonly address?: string;
    readonly googlePlaceId?: string;
    readonly latitude?: number;
    readonly longitude?: number;
  };
  readonly court?: { readonly id: string; readonly name: string };
  readonly details?: { readonly label: string; readonly path: string };
  readonly status: "confirmed" | "waitlisted" | "needs-action";
  readonly amount: { readonly amountMinor: number; readonly currency: string };
  readonly participantNames?: readonly string[];
  readonly participants?: readonly {
    readonly id: string;
    readonly personId: string;
    readonly displayName: string;
    readonly avatarUrl?: string;
    readonly role?: "host" | "player" | "organizer" | "guest";
    readonly status: string;
    readonly attendanceStatus?:
      "scheduled" | "attended" | "no-show" | "cancelled";
  }[];
  readonly paymentStatus?: "free" | "paid" | "payment-required" | "refunded";
  readonly canEdit?: boolean;
  readonly canCancel?: boolean;
  readonly cancellationDeadline?: string;
  readonly addedBy?: {
    readonly personId: string;
    readonly displayName: string;
  };
  readonly paidBy?: {
    readonly personId: string;
    readonly displayName: string;
  };
  readonly pairedSpotCount?: number;
  readonly pickup?: {
    readonly capacity: number;
    readonly confirmedCount: number;
    readonly spotsRemaining: number;
    readonly waitlistEnabled: boolean;
    readonly approvalRequired: boolean;
    readonly visibility: "public" | "unlisted";
    readonly note?: string;
    readonly pricePerPerson: {
      readonly amountMinor: number;
      readonly currency: string;
    };
    readonly canAddPlayers: boolean;
    readonly canReportAttendance?: boolean;
    readonly isCreator: boolean;
    readonly invitationStatus?: "invited";
  };
  readonly team?: {
    readonly divisionId: string;
    readonly claimToken: string;
    readonly expectedTeamSize: number;
    readonly paymentMode: "self" | "team";
    readonly status: string;
    readonly roster: readonly {
      readonly personId?: string;
      readonly inviteTarget?: string;
      readonly displayName: string;
      readonly status: "captain" | "selected" | "invited" | "claimed";
      readonly paid: boolean;
      readonly editable: boolean;
    }[];
  };
};

export type ManagedParticipant = NonNullable<
  ManagedBooking["participants"]
>[number];

/** A member of the team as the host edits it, before it is saved. */
export interface RosterDraftMember {
  readonly personId?: string;
  readonly inviteTarget?: string;
  readonly displayName?: string;
  readonly paid?: boolean;
  readonly editable?: boolean;
}

export interface PickupDraft {
  readonly title: string;
  readonly venueName: string;
  readonly capacity: string;
  readonly note: string;
  readonly waitlistEnabled: boolean;
  readonly approvalRequired: boolean;
  readonly visibility: "public" | "unlisted";
}

export function moneyText(amount: {
  readonly amountMinor: number;
  readonly currency: string;
}): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: amount.currency,
  }).format(amount.amountMinor / 100);
}

export type ChipTone = "neutral" | "ok" | "warn";

/** The booking's state in words; it is also the sheet's title. */
export function statusLabel(
  status: ManagedBooking["status"],
  cancelled: boolean,
): string {
  if (cancelled) return "Booking cancelled";
  return status === "needs-action"
    ? "Action needed"
    : status === "waitlisted"
      ? "Waitlisted"
      : "Registered";
}

export function statusChip(
  status: ManagedBooking["status"],
  cancelled: boolean,
): { readonly text: string; readonly tone: ChipTone } {
  if (cancelled) return { text: "Cancelled", tone: "neutral" };
  return {
    text: statusLabel(status, false),
    tone:
      status === "needs-action"
        ? "warn"
        : status === "waitlisted"
          ? "neutral"
          : "ok",
  };
}

/** What has been paid, with the amount exactly where it has always shown. */
export function paymentChip(booking: ManagedBooking): {
  readonly text: string;
  readonly tone: ChipTone;
} {
  if (booking.paymentStatus === "free") return { text: "Free", tone: "ok" };
  if (booking.paymentStatus === "paid")
    return { text: `Paid · ${moneyText(booking.amount)}`, tone: "ok" };
  if (booking.paymentStatus === "refunded")
    return { text: "Refunded", tone: "neutral" };
  return {
    text: `Payment needed · ${moneyText(booking.amount)}`,
    tone: "warn",
  };
}

function zone(booking: ManagedBooking) {
  return booking.venueTimezone ? { timeZone: booking.venueTimezone } : {};
}

/** "Saturday, June 6 at 5:00 PM" in the venue's own time. */
export function whenText(booking: ManagedBooking): string {
  return new Date(booking.startsAt).toLocaleString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    ...zone(booking),
  });
}

export function timeRangeText(booking: ManagedBooking): string {
  const time = (value: string) =>
    new Date(value).toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      ...zone(booking),
    });
  return `${time(booking.startsAt)} – ${time(booking.endsAt)}`;
}

export function bookingLocation(
  booking: ManagedBooking,
): NonNullable<ManagedBooking["location"]> {
  return booking.location ?? { label: booking.venueName };
}

export function shareDetailsFor(
  booking: ManagedBooking,
  webUrl: string,
): ShareableBookingDetails {
  const location = bookingLocation(booking);
  const detailsUrl = booking.details
    ? `${webUrl}${booking.details.path}`
    : undefined;
  return {
    title: booking.title,
    startsAt: booking.startsAt,
    endsAt: booking.endsAt,
    ...(booking.venueTimezone ? { timezone: booking.venueTimezone } : {}),
    ...(booking.organization?.name
      ? { organizationName: booking.organization.name }
      : {}),
    locationName: location.label,
    ...(location.address ? { address: location.address } : {}),
    ...(booking.court?.name ? { courtName: booking.court.name } : {}),
    ...(booking.participantNames?.length
      ? { playerNames: booking.participantNames }
      : {}),
    ...(detailsUrl ? { detailsUrl } : {}),
  };
}

/** The static map picture for the booking's address, when it has one. */
export function mapImageUrl(
  booking: ManagedBooking,
  webUrl: string,
): string | undefined {
  const location = bookingLocation(booking);
  if (!location.address) return undefined;
  const where =
    location.latitude !== undefined && location.longitude !== undefined
      ? `latitude=${encodeURIComponent(String(location.latitude))}&longitude=${encodeURIComponent(String(location.longitude))}`
      : `address=${encodeURIComponent(location.address)}`;
  return `${webUrl}/api/places/map?${where}`;
}

export function rosterDraftFrom(booking?: ManagedBooking): RosterDraftMember[] {
  return (
    booking?.team?.roster
      .filter((member) => member.status !== "captain")
      .map((member) => ({
        ...(member.personId ? { personId: member.personId } : {}),
        ...(member.inviteTarget ? { inviteTarget: member.inviteTarget } : {}),
        displayName: member.displayName,
        paid: member.paid,
        editable: member.editable,
      })) ?? []
  );
}

export function pickupDraftFrom(booking?: ManagedBooking): PickupDraft {
  return {
    title: booking?.title ?? "",
    venueName: booking?.venueName ?? "",
    capacity: String(booking?.pickup?.capacity ?? 4),
    note: booking?.pickup?.note ?? "",
    waitlistEnabled: booking?.pickup?.waitlistEnabled ?? true,
    approvalRequired: booking?.pickup?.approvalRequired ?? false,
    visibility: booking?.pickup?.visibility ?? "public",
  };
}

/** The fewest total spots a hosted match can be edited down to. */
export function minimumSpots(confirmedCount: number): number {
  return Math.max(2, confirmedCount);
}

/** The edited match's capacity, or why the edit cannot be saved. */
export function pickupDraftCheck(
  draft: PickupDraft,
  confirmedCount: number,
):
  | { readonly ok: true; readonly capacity: number }
  | { readonly ok: false; readonly error: string } {
  const capacity = Number.parseInt(draft.capacity, 10);
  const minimum = minimumSpots(confirmedCount);
  if (
    draft.title.trim().length < 2 ||
    draft.venueName.trim().length < 2 ||
    !Number.isSafeInteger(capacity) ||
    capacity < minimum ||
    capacity > 100
  )
    return {
      ok: false,
      error: `Use a title and venue, with ${minimum}–100 total spots.`,
    };
  return { ok: true, capacity };
}

/** Who a host can report attendance for: confirmed or checked in. */
export function reportableParticipants(
  booking: ManagedBooking,
): ManagedParticipant[] {
  return (booking.participants ?? []).filter((participant) =>
    ["confirmed", "checked-in"].includes(participant.status),
  );
}

export function attendanceLine(participant: ManagedParticipant): string {
  return participant.role === "host"
    ? "Host"
    : participant.attendanceStatus === "attended"
      ? "Checked in"
      : participant.attendanceStatus === "no-show"
        ? "No-show"
        : "Awaiting report";
}

/** "Captain", "Invited", "Claimed": a roster status as a word. */
export function memberStatusLabel(status: string): string {
  const words = status === "captain" ? "Captain" : status.replaceAll("-", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function pickupRosterLine(
  pickup: NonNullable<ManagedBooking["pickup"]>,
): string {
  return `${pickup.capacity} total spots${
    pickup.waitlistEnabled ? " · waitlist enabled" : " · waitlist off"
  } · you can invite or cover more players`;
}

/** What an invited player is asked to do, with "and pay" only when it costs. */
export function invitationLine(booking: ManagedBooking): string {
  const paid = (booking.pickup?.pricePerPerson.amountMinor ?? 0) > 0;
  return `${booking.addedBy?.displayName ?? "A player"} invited you. Confirm${
    paid ? " and pay" : ""
  } to claim an open place.`;
}

export function invitationAction(booking: ManagedBooking): string {
  const price = booking.pickup?.pricePerPerson;
  return price && price.amountMinor > 0
    ? `Confirm & pay ${moneyText(price)}`
    : "Confirm my place";
}

/** Who added the player and who manages (and paid for) the place. */
export function attributionWords(booking: ManagedBooking):
  | {
      readonly title: string;
      readonly who: string;
      readonly line: string;
      readonly body: string;
    }
  | undefined {
  const addedBy = booking.addedBy;
  if (!addedBy) return undefined;
  const paidBy = booking.paidBy;
  return {
    title: `You were added to this match by ${addedBy.displayName}`,
    who: paidBy?.displayName ?? addedBy.displayName,
    line: paidBy
      ? `Spot paid by ${paidBy.displayName}`
      : `Spot added by ${addedBy.displayName}`,
    body: paidBy
      ? `${paidBy.displayName} manages this paired booking. Ask them to change or cancel both places.`
      : `${addedBy.displayName} manages this place. Ask them if you need to cancel it.`,
  };
}

/** "1 place is" / "3 places are", counting the player alone as one. */
export function placesConfirmedText(selectedCount: number, free: boolean) {
  const count = selectedCount || 1;
  return `${count} ${free ? "free " : ""}${
    count === 1 ? "place is" : "places are"
  } confirmed.`;
}

/**
 * A team entry is complete when every spot is held by someone who is really
 * on it: the captain and players who claimed theirs. An invitation that has
 * not been taken up does not count.
 */
export function teamComplete(team: NonNullable<ManagedBooking["team"]>) {
  const held = team.roster.filter(
    (member) => member.status === "captain" || member.status === "claimed",
  ).length;
  return team.expectedTeamSize > 0 && held >= team.expectedTeamSize;
}
