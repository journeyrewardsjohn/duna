/**
 * Where a finished flow lands (owner direction, 6 December 2026). Once a
 * booking is confirmed or a purchase is made, Done (or closing the
 * confirmation any other way: the close control, a swipe down, the hardware
 * Back) never shows the screen the flow started from. It shows the details
 * of what the person just got, or Home, and the flow's screens are taken off
 * the stack so Back from there goes Home.
 *
 * Every flow says where it ends with one `FlowDestination` and hands it to
 * `shell.finishFlowTo`. Pure: the shell (`DunaApp`) closes its sheets, runs
 * `action`, then opens `sheet`. A failed or cancelled payment never comes
 * here: the person stays in the flow to try again.
 */
import type { EventSummary } from "@duna/core";
import type { ShellAction } from "./shell-state";

export type FlowDestination =
  | { readonly kind: "home" }
  /** A court or shared booking: its own sheet, over Home. */
  | { readonly kind: "booking"; readonly bookingId: string }
  /**
   * A session booked from a club page, known by its name and start. Its
   * booking opens when the person's plans have it; otherwise Home.
   */
  | {
      readonly kind: "booked-session";
      readonly title: string;
      readonly startsAt: string;
    }
  /** A session found in Find: the session itself, now saying "booked". */
  | { readonly kind: "session"; readonly occurrenceId: string }
  /** An open match (joined, paid for or just made): the match's sheet. */
  | { readonly kind: "match"; readonly pickupSessionId: string }
  /** An event entered or a ticket bought: the event's details. */
  | { readonly kind: "event"; readonly event: EventSummary }
  /** A tournament entered: its event day. */
  | { readonly kind: "event-day"; readonly target: string }
  /** A membership or credits: the club's card in the wallet. */
  | { readonly kind: "wallet"; readonly organizationId?: string };

/** The sheet the shell opens over Home once the flow's own sheet has gone. */
export type FlowSheet = Extract<
  FlowDestination,
  { kind: "booking" | "booked-session" | "match" | "event" }
>;

export interface FlowLanding {
  readonly action: Extract<ShellAction, { type: "finish" }>;
  readonly sheet?: FlowSheet;
}

export function flowLanding(destination: FlowDestination): FlowLanding {
  switch (destination.kind) {
    case "home":
      return { action: { type: "finish" } };
    case "booking":
    case "booked-session":
    case "match":
    case "event":
      return { action: { type: "finish" }, sheet: destination };
    case "session":
      return {
        action: {
          type: "finish",
          route: "session",
          targetId: destination.occurrenceId,
        },
      };
    case "event-day":
      return {
        action: {
          type: "finish",
          route: "eventDay",
          targetId: destination.target,
        },
      };
    case "wallet":
      return {
        action: {
          type: "finish",
          route: "wallet",
          ...(destination.organizationId
            ? { targetId: destination.organizationId }
            : {}),
        },
      };
  }
}

/** Where an event's sign-up ends once its confirmation is left. */
export function registrationDestination(
  event: EventSummary,
  outcome: { readonly entered: boolean },
): FlowDestination {
  if (event.kind === "pickup")
    return { kind: "match", pickupSessionId: event.id };
  // A player who is in a tournament has an event day; a request still
  // waiting for the organiser, or a spectator's ticket, has the event.
  if (event.kind === "tournament" && outcome.entered)
    return { kind: "event-day", target: event.slug || event.id };
  return { kind: "event", event };
}

/** Where a club purchase ends once its confirmation is left. */
export function clubPurchaseDestination(input: {
  readonly item: {
    readonly type: string;
    readonly subtype: string;
    readonly title: string;
  };
  readonly organizationId: string;
  /** The session booked with it, when a time was chosen. */
  readonly occurrence?: { readonly startsAt: string };
}): FlowDestination {
  const { item } = input;
  if (
    item.subtype === "credit-pack" ||
    (item.type === "plan" && item.subtype === "membership")
  )
    return { kind: "wallet", organizationId: input.organizationId };
  if (input.occurrence)
    return {
      kind: "booked-session",
      title: item.title,
      startsAt: input.occurrence.startsAt,
    };
  // Anything else (a lesson still to schedule, a product) has no page of
  // its own in the app.
  return { kind: "home" };
}

/** The booking in the person's plans a `booked-session` means, if any. */
export function bookedSessionId(
  bookings: readonly {
    readonly id: string;
    readonly title: string;
    readonly startsAt: string;
  }[],
  session: { readonly title: string; readonly startsAt: string },
): string | undefined {
  const at = Date.parse(session.startsAt);
  return bookings.find(
    (booking) =>
      booking.title === session.title &&
      Math.abs(Date.parse(booking.startsAt) - at) < 60_000,
  )?.id;
}
