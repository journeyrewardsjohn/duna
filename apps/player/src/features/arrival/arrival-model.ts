/**
 * Arrival in the Player app: the decisions, with no device in them. When to
 * show Duna's own "why" screen and when the system may ask; which places to
 * watch for today; when an arrival is worth a prompt; and what the check-in
 * sheet shows next. docs/product/arrival.md.
 */
import {
  geoDistanceMeters,
  type GeoPoint,
  type LocationSwitches,
} from "@duna/core";
import type {
  ArrivalCommitment,
  CheckInSelf,
  CheckInSelfTodo,
} from "@duna/api";

/* ----------------------------------------------------------- permission */

export type PermissionAnswer = "undetermined" | "granted" | "denied";

export interface LocationPermission {
  /** "While Using the App". */
  readonly whenInUse: PermissionAnswer;
  /** "Always". Asked only after While Using, on its own explained step. */
  readonly always: PermissionAnswer;
}

/** What this device remembers about asking (never a position). */
export interface LocationAsked {
  /** Duna's own "why" screen was shown and answered. */
  readonly introAnswered?: "continue" | "not-now";
  /** The "Always" step was shown and the person said not now. */
  readonly alwaysDeclined?: boolean;
  /** The one gentle reminder was shown (ISO). There is never a second. */
  readonly remindedAt?: string;
}

export type LocationStep =
  /** Duna's screen: why, what is shared, with whom, how to switch it off. */
  | "intro"
  /** The system's "While Using" question (only ever after the intro). */
  | "ask-when-in-use"
  /** Duna's second screen: why "Always" helps, before the system asks. */
  | "explain-always"
  | "ask-always"
  /** The system will not ask again: point to Settings, nothing more. */
  | "settings"
  | "done";

/**
 * The next step when the person turns a location feature on (or opens the
 * intro). Apple's two-step rule: While Using first; Always later, on its own
 * step, and only for a feature that works in the background.
 */
export function locationStep(input: {
  readonly permission: LocationPermission;
  readonly asked: LocationAsked;
  /** A switch that needs the background is on (arrival check-in, nearby). */
  readonly wantsBackground: boolean;
  /** The person just tapped Continue on the screen showing now. */
  readonly continued?: "intro" | "explain-always";
}): LocationStep {
  const { permission, asked } = input;
  if (permission.whenInUse === "denied") return "settings";
  if (permission.whenInUse === "undetermined") {
    return input.continued === "intro" ? "ask-when-in-use" : "intro";
  }
  if (!input.wantsBackground || permission.always === "granted") return "done";
  if (permission.always === "denied") return "done";
  if (input.continued === "explain-always") return "ask-always";
  return asked.alwaysDeclined ? "done" : "explain-always";
}

/**
 * Whether to show the one gentle reminder: location was declined or never
 * asked, there is something to check in to today, and no reminder was ever
 * shown on this device.
 */
export function locationReminderDue(input: {
  readonly permission: LocationPermission;
  readonly asked: LocationAsked;
  readonly hasCommitmentToday: boolean;
}): boolean {
  if (input.asked.remindedAt || !input.hasCommitmentToday) return false;
  if (input.permission.whenInUse === "granted") return false;
  return (
    input.permission.whenInUse === "denied" ||
    input.asked.introAnswered === "not-now"
  );
}

/** What each switch can do with the permission the phone has now. */
export function switchReach(input: {
  readonly permission: LocationPermission;
  readonly switches: LocationSwitches;
}): Record<keyof LocationSwitches, "off" | "full" | "open-only" | "blocked"> {
  const reach = (on: boolean, background: boolean) =>
    !on
      ? ("off" as const)
      : input.permission.whenInUse !== "granted"
        ? ("blocked" as const)
        : background && input.permission.always !== "granted"
          ? ("open-only" as const)
          : ("full" as const);
  return {
    arrivalCheckIn: reach(input.switches.arrivalCheckIn, true),
    shareEta: reach(input.switches.shareEta, true),
    nearbySuggestions: reach(input.switches.nearbySuggestions, true),
  };
}

/* -------------------------------------------------------------- regions */

/** iOS allows 20 regions per app; Duna keeps to a handful. */
export const ARRIVAL_MAX_REGIONS = 8;
/** iOS is unreliable below about 100 m. */
export const ARRIVAL_MIN_REGION_METERS = 100;

export interface ArrivalRegion extends GeoPoint {
  /** `duna-arrival:<place id>`. */
  readonly identifier: string;
  readonly radius: number;
}

const active = (commitment: ArrivalCommitment, now: number) =>
  commitment.state !== "checked-in" &&
  Date.parse(commitment.endsAt) > now &&
  (commitment.arrivalCheckIn || commitment.shareEta);

/**
 * The places to watch for: today's commitments only (the server lists
 * nothing further than six hours ahead), soonest first, one region per
 * place, at most eight. Anything not in this list is removed.
 */
export function planRegions(
  commitments: readonly ArrivalCommitment[],
  now: Date,
): ArrivalRegion[] {
  const regions = new Map<string, ArrivalRegion>();
  const sorted = [...commitments]
    .filter((commitment) => active(commitment, now.getTime()))
    .sort(
      (left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt),
    );
  for (const commitment of sorted) {
    for (const place of commitment.places) {
      const identifier = `duna-arrival:${place.id}`;
      if (regions.has(identifier)) continue;
      if (regions.size >= ARRIVAL_MAX_REGIONS) return [...regions.values()];
      regions.set(identifier, {
        identifier,
        latitude: place.latitude,
        longitude: place.longitude,
        radius: Math.max(ARRIVAL_MIN_REGION_METERS, commitment.radiusMeters),
      });
    }
  }
  return [...regions.values()];
}

export const commitmentKey = (commitment: ArrivalCommitment) =>
  `${commitment.personId}:${commitment.target.kind}:${commitment.target.id}`;

/**
 * What to offer a check-in for on arriving at a place: something of today
 * at that place whose check-in window is open, not yet checked in, with
 * arrival check-in on, and not already offered. Soonest first.
 */
export function arrivalPrompts(input: {
  readonly commitments: readonly ArrivalCommitment[];
  readonly placeId: string;
  readonly now: Date;
  readonly prompted: readonly string[];
}): ArrivalCommitment[] {
  const now = input.now.getTime();
  return input.commitments
    .filter(
      (commitment) =>
        commitment.arrivalCheckIn &&
        commitment.state !== "checked-in" &&
        commitment.places.some((place) => place.id === input.placeId) &&
        now >= Date.parse(commitment.opensAt) &&
        now < Date.parse(commitment.endsAt) &&
        !input.prompted.includes(commitmentKey(commitment)),
    )
    .sort(
      (left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt),
    );
}

/** The nearest of a commitment's places and how far it is. */
export function nearestPlace(
  commitment: ArrivalCommitment,
  position: GeoPoint,
): { readonly placeId: string; readonly meters: number } | undefined {
  return commitment.places
    .map((place) => ({
      placeId: place.id,
      meters: geoDistanceMeters(position, place),
    }))
    .sort((left, right) => left.meters - right.meters)[0];
}

/* ---------------------------------------------------------------- words */

const LABEL: Record<ArrivalCommitment["label"], string> = {
  session: "session",
  lesson: "lesson",
  class: "class",
  event: "event",
  "open-play": "open play",
  "court-booking": "court booking",
  match: "match",
  coaching: "session",
};

export function clockTime(iso: string, locale = "en-US"): string {
  return new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

/** "Group training · 5:00 PM · Court 3" (the court only when known). */
export function commitmentLine(commitment: ArrivalCommitment): string {
  return [
    commitment.title,
    clockTime(commitment.startsAt),
    commitment.courtName ?? commitment.placeName,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The local notification on arriving. Names the thing, never a position. */
export function arrivalNotice(commitment: ArrivalCommitment): {
  readonly title: string;
  readonly body: string;
} {
  const junior = commitment.forJunior;
  return {
    title: `It looks like ${junior ? `${commitment.personName} has` : "you've"} arrived`,
    body: `Check in now for ${junior ? "their" : "your"} ${LABEL[commitment.label]}: ${commitmentLine(commitment)}.`,
  };
}

/* ---------------------------------------------------------------- sheet */

export type SheetStep =
  /** "It looks like you've arrived. Check in now?" */
  | { readonly kind: "offer" }
  | { readonly kind: "choose" }
  | { readonly kind: "pay"; readonly todo: CheckInSelfTodo }
  | { readonly kind: "sign"; readonly todo: CheckInSelfTodo }
  | { readonly kind: "wait"; readonly todo: CheckInSelfTodo }
  /** The phone is not at the place, or its position was not good enough. */
  | { readonly kind: "not-here"; readonly todo: CheckInSelfTodo }
  /** Only the desk can do it (the club's setting, a junior, a lapsed plan). */
  | { readonly kind: "desk"; readonly todo: CheckInSelfTodo }
  | { readonly kind: "closed"; readonly todo: CheckInSelfTodo }
  | { readonly kind: "done"; readonly already: boolean };

const STEP_OF: Record<
  CheckInSelfTodo["code"],
  Exclude<SheetStep["kind"], "offer" | "choose" | "done">
> = {
  PAYMENT_OWED: "pay",
  WAIVER_NEEDED: "sign",
  TOO_EARLY: "wait",
  NOT_AT_THE_PLACE: "not-here",
  LOCATION_NOT_FRESH: "not-here",
  SELF_CHECK_IN_OFF: "desk",
  ASK_THE_DESK: "desk",
  MEMBERSHIP_LAPSED: "desk",
  NOT_BOOKED: "closed",
  TOO_LATE: "closed",
};

/**
 * What the sheet shows after the server answers. The server lists what is
 * in the way most important first; payment always comes before the waiver,
 * and the check-in only after both.
 */
export function sheetStep(result: CheckInSelf): SheetStep {
  if (result.status === "checked-in") return { kind: "done", already: false };
  if (result.status === "already-checked-in") {
    return { kind: "done", already: true };
  }
  if (result.status === "choose") return { kind: "choose" };
  const order: CheckInSelfTodo["code"][] = ["PAYMENT_OWED", "WAIVER_NEEDED"];
  const todo =
    order
      .map((code) => result.todo.find((entry) => entry.code === code))
      .find(Boolean) ?? result.todo[0];
  if (!todo) {
    return {
      kind: "closed",
      todo: { code: "NOT_BOOKED", message: "Nothing to check in to here." },
    };
  }
  return { kind: STEP_OF[todo.code], todo } as SheetStep;
}

export interface SheetProgress {
  readonly label: "Pay" | "Sign" | "Check in";
  readonly state: "done" | "now" | "next";
}

/**
 * The steps across the top of the sheet. A step appears only if it was ever
 * needed in this visit (`seen`), so a simple check-in shows no ladder.
 */
export function sheetProgress(input: {
  readonly step: SheetStep;
  readonly seen: readonly ("pay" | "sign")[];
}): SheetProgress[] {
  if (input.seen.length === 0) return [];
  const now =
    input.step.kind === "pay"
      ? "Pay"
      : input.step.kind === "sign"
        ? "Sign"
        : "Check in";
  const labels = [
    ...(input.seen.includes("pay") ? (["Pay"] as const) : []),
    ...(input.seen.includes("sign") ? (["Sign"] as const) : []),
    "Check in" as const,
  ];
  const at = labels.indexOf(now);
  const finished = input.step.kind === "done";
  return labels.map((label, index) => ({
    label,
    state: finished || index < at ? "done" : index === at ? "now" : "next",
  }));
}

export function formatOwed(todo: CheckInSelfTodo): string | undefined {
  if (!todo.amountMinor || !todo.currency) return undefined;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: todo.currency,
  }).format(todo.amountMinor / 100);
}
