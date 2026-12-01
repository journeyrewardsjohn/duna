/**
 * Demo fixtures: smart check-in (CHECKIN). A handful of fictional people at
 * the demo club in the states a front desk meets in a morning, each with a
 * pass code that types like a real one. Times are derived from the `now` the
 * caller passes in. Typed structurally (this package never imports
 * `@duna/api`); `check-in.test.ts` in the API parses every answer with the
 * contract.
 */
import { demoOrganization, demoPeople, demoVenues } from "../demo";
import { demoId } from "./ids";

const id = (sequence: number) => demoId("check-in", sequence);
const theo = demoPeople.find((person) => person.handle === "theopark")!;
const noa = demoPeople.find((person) => person.handle === "noawilliams")!;
const sam = demoPeople.find((person) => person.handle === "samrivera")!;
const elena = demoPeople.find((person) => person.handle === "elenatorres")!;
const place = demoVenues[0]!;

/** A demo pass code: the right shape, a fixed key per person. */
const code = (n: number) =>
  `DP1DEMQ${String(n).padStart(22, "0")}000000DEMQS1GNATVRE`;

export interface DemoCheckInViewer {
  readonly paidState: boolean;
  readonly amounts: boolean;
  readonly takesPayment: boolean;
  readonly staffActions: boolean;
}

type State = "ready" | "blocked" | "checked-in";
type Kind =
  | "catalog-session"
  | "session"
  | "court-booking"
  | "match"
  | "member-entry"
  | "staff-arrival";

interface DemoMatch {
  readonly target: { readonly kind: Kind; readonly id: string };
  readonly label:
    | "session"
    | "lesson"
    | "class"
    | "event"
    | "open-play"
    | "court-booking"
    | "match"
    | "coaching";
  readonly title: string;
  /** Minutes from now. */
  readonly starts: number;
  readonly minutes: number;
  readonly courtName?: string;
  readonly role?: "coach";
  readonly booked?: false;
  readonly owedMinor?: number;
  readonly waiver?: true;
  readonly lapsed?: true;
  readonly notBooked?: true;
  readonly sessionCount?: number;
}

interface DemoPerson {
  readonly id: string;
  readonly displayName: string;
  readonly isJunior: boolean;
  readonly code: string;
  readonly membership: {
    readonly state: "active" | "lapsed" | "none" | "staff";
    readonly planName?: string;
  };
  readonly matches: readonly DemoMatch[];
}

/** The pass that was replaced, and one nobody at this club holds. */
export const demoCheckInCodes = {
  revoked: code(90),
  elsewhere: code(91),
} as const;

export const demoCheckInPeople: readonly DemoPerson[] = [
  {
    // One thing, nothing in the way.
    id: noa.id,
    displayName: noa.displayName,
    isJunior: false,
    code: code(1),
    membership: { state: "active", planName: "Sand Club" },
    matches: [
      {
        target: { kind: "catalog-session", id: id(101) },
        label: "class",
        title: "Morning skills class",
        starts: 20,
        minutes: 75,
        courtName: "Court 2",
      },
    ],
  },
  {
    // Owes for a court.
    id: sam.id,
    displayName: sam.displayName,
    isJunior: false,
    code: code(2),
    membership: { state: "none" },
    matches: [
      {
        target: { kind: "court-booking", id: id(102) },
        label: "court-booking",
        title: "Court booking · Court 4",
        starts: 10,
        minutes: 60,
        courtName: "Court 4",
        owedMinor: 2000,
      },
    ],
  },
  {
    // Waiver not signed; a second thing later.
    id: elena.id,
    displayName: elena.displayName,
    isJunior: false,
    code: code(3),
    membership: { state: "active", planName: "Sand Club" },
    matches: [
      {
        target: { kind: "session", id: id(103) },
        label: "event",
        title: "Winter Doubles Open",
        starts: 30,
        minutes: 300,
        waiver: true,
      },
      {
        target: { kind: "match", id: id(104) },
        label: "match",
        title: "Friendly 2 v 2",
        starts: 200,
        minutes: 60,
        courtName: "Court 1",
      },
    ],
  },
  {
    // A junior: first name and last initial, no photo.
    id: id(4),
    displayName: "Mia L.",
    isJunior: true,
    code: code(4),
    membership: { state: "active", planName: "Juniors" },
    matches: [
      {
        target: { kind: "catalog-session", id: id(105) },
        label: "class",
        title: "Juniors after-school class",
        starts: 15,
        minutes: 60,
        courtName: "Court 3",
      },
    ],
  },
  {
    // A coach arriving.
    id: theo.id,
    displayName: theo.displayName,
    isJunior: false,
    code: code(5),
    membership: { state: "staff" },
    matches: [
      {
        target: { kind: "staff-arrival", id: demoOrganization.id },
        label: "coaching",
        title: "Coaching 3 sessions today",
        starts: 20,
        minutes: 75,
        role: "coach",
        sessionCount: 3,
      },
    ],
  },
  {
    // Not booked on anything.
    id: id(6),
    displayName: "Jordan Blake",
    isJunior: false,
    code: code(6),
    membership: { state: "none" },
    matches: [],
  },
  {
    // Membership lapsed, open play is on.
    id: id(7),
    displayName: "Priya Nair",
    isJunior: false,
    code: code(7),
    membership: { state: "lapsed", planName: "Sand Club" },
    matches: [
      {
        target: { kind: "member-entry", id: id(106) },
        label: "open-play",
        title: "Open play",
        starts: -30,
        minutes: 180,
        booked: false,
        lapsed: true,
      },
    ],
  },
  {
    // Two things ready: the desk chooses.
    id: id(8),
    displayName: "Marcus Hale",
    isJunior: false,
    code: code(8),
    membership: { state: "active", planName: "Sand Club" },
    matches: [
      {
        target: { kind: "catalog-session", id: id(107) },
        label: "lesson",
        title: "Private lesson with Theo",
        starts: 25,
        minutes: 60,
        courtName: "Court 1",
      },
      {
        target: { kind: "member-entry", id: id(106) },
        label: "open-play",
        title: "Open play",
        starts: -30,
        minutes: 180,
        booked: false,
      },
    ],
  },
];

export const demoCheckInSettings = {
  opensMinutesBefore: 60,
  closesMinutesAfterEnd: 0,
  autoConfirm: false,
  autoConfirmSeconds: 3,
  selfCheckIn: false,
  arrivalCheckIn: true,
  arrivalRadiusMeters: 150,
} as const;

function localDate(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: demoOrganization.timezone,
  }).format(now);
}

function matchOut(
  person: DemoPerson,
  match: DemoMatch,
  now: Date,
  viewer: DemoCheckInViewer,
  done: ReadonlySet<string>,
) {
  const startsAt = new Date(now.getTime() + match.starts * 60_000);
  const endsAt = new Date(startsAt.getTime() + match.minutes * 60_000);
  const checkedIn = done.has(`${person.id}:${match.target.id}`);
  const blockers = checkedIn
    ? []
    : [
        ...(match.lapsed
          ? [
              {
                code: "membership-lapsed" as const,
                message: "Membership has lapsed.",
                ...(viewer.staffActions
                  ? { action: { kind: "renew-membership" as const } }
                  : {}),
              },
            ]
          : []),
        ...(match.owedMinor
          ? [
              viewer.paidState
                ? {
                    code: "payment-owed" as const,
                    message: "Payment owed.",
                    ...(viewer.takesPayment
                      ? {
                          action: {
                            kind: "take-payment" as const,
                            scheduleSource: "court-booking" as const,
                            scheduleItemId: match.target.id,
                            localDate: localDate(startsAt),
                          },
                        }
                      : {}),
                  }
                : {
                    code: "desk-hold" as const,
                    message: "The front desk needs to see this person first.",
                  },
            ]
          : []),
        ...(match.waiver
          ? [
              {
                code: "waiver-unsigned" as const,
                message: "Waiver not signed.",
                action: {
                  kind: "sign-waiver" as const,
                  documentTitle: "Club waiver",
                  url: `https://duna.coach/waivers/complete?organizationId=${demoOrganization.id}&waiverDocumentId=${id(200)}&subjectPersonId=${person.id}`,
                },
              },
            ]
          : []),
        ...(match.starts > demoCheckInSettings.opensMinutesBefore
          ? [
              {
                code: "too-early" as const,
                message: "Check-in has not opened yet.",
              },
            ]
          : []),
      ];
  const state: State = checkedIn
    ? "checked-in"
    : blockers.length > 0
      ? "blocked"
      : "ready";
  return {
    target: match.target,
    label: match.label,
    title: match.title,
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
    ...(match.target.kind === "staff-arrival"
      ? {}
      : { placeId: place.id, placeName: place.name }),
    ...(match.courtName ? { courtName: match.courtName } : {}),
    role: match.role ?? ("player" as const),
    booked: match.booked ?? true,
    state,
    ...(checkedIn ? { checkedInAt: now.toISOString() } : {}),
    blockers,
    ...(match.owedMinor && !checkedIn && viewer.paidState
      ? {
          payment: viewer.amounts
            ? { amountMinor: match.owedMinor, currency: "USD" }
            : {},
        }
      : {}),
    ...(match.sessionCount ? { sessionCount: match.sessionCount } : {}),
  };
}

const order = { ready: 0, blocked: 1, "checked-in": 2 } as const;

/**
 * `done`: `personId:targetId` pairs already checked in during this browser
 * session (the demo keeps them in the page, not on the server).
 */
export function demoCheckInResolve(input: {
  readonly code?: string;
  readonly personId?: string;
  readonly now: Date;
  readonly viewer: DemoCheckInViewer;
  readonly done?: readonly string[];
}) {
  const base = {
    matches: [],
    canOverride: input.viewer.staffActions,
    canBook: input.viewer.staffActions,
    settings: { ...demoCheckInSettings },
    resolvedAt: input.now.toISOString(),
  };
  const typed = input.code?.toUpperCase() ?? "";
  if (typed.includes(demoCheckInCodes.revoked)) {
    return { ...base, outcome: "pass-revoked" as const };
  }
  if (typed.includes(demoCheckInCodes.elsewhere)) {
    return { ...base, outcome: "not-at-this-club" as const };
  }
  const person = demoCheckInPeople.find((candidate) =>
    input.code
      ? typed.includes(candidate.code)
      : candidate.id === input.personId,
  );
  if (!person) return { ...base, outcome: "not-found" as const };
  const done = new Set(input.done ?? []);
  return {
    ...base,
    outcome: "matched" as const,
    person: {
      id: person.id,
      displayName: person.displayName,
      isJunior: person.isJunior,
    },
    membership: person.membership,
    ...(input.code ? { codeFreshness: "static" as const } : {}),
    matches: person.matches
      .map((match) => matchOut(person, match, input.now, input.viewer, done))
      .sort(
        (left, right) =>
          order[left.state] - order[right.state] ||
          Number(!left.booked) - Number(!right.booked) ||
          left.startsAt.localeCompare(right.startsAt),
      ),
  };
}

/** What the confirm would answer; nothing is kept on the server. */
export function demoCheckInConfirm(input: {
  readonly personId: string;
  readonly target: { readonly kind: Kind; readonly id: string };
  readonly override?: { readonly reason: string };
  readonly now: Date;
  readonly at: Date;
  readonly viewer: DemoCheckInViewer;
}) {
  const resolved = demoCheckInResolve({
    personId: input.personId,
    now: input.now,
    viewer: input.viewer,
  });
  const match = resolved.matches.find(
    (candidate) =>
      candidate.target.kind === input.target.kind &&
      candidate.target.id === input.target.id,
  );
  if (!match) {
    return {
      status: "refused" as const,
      target: input.target,
      refusal: {
        code: "TARGET_NOT_AVAILABLE" as const,
        message: "This can't be checked in to right now. Scan the pass again.",
        blockers: [],
      },
    };
  }
  if (match.blockers.length > 0 && !input.override) {
    return {
      status: "refused" as const,
      target: input.target,
      refusal: {
        code: "BLOCKED" as const,
        message: "Something needs sorting before check-in.",
        blockers: match.blockers,
      },
    };
  }
  if (match.blockers.length > 0 && !input.viewer.staffActions) {
    return {
      status: "refused" as const,
      target: input.target,
      refusal: {
        code: "OVERRIDE_NOT_ALLOWED" as const,
        message: "The front desk can check this person in.",
        blockers: match.blockers,
      },
    };
  }
  return {
    status: "checked-in" as const,
    target: input.target,
    checkedInAt: input.at.toISOString(),
  };
}

/** Two people already in when the desk opens the page. */
export function demoCheckInToday(now: Date) {
  return {
    localDate: localDate(now),
    entries: [
      {
        id: id(301),
        person: { id: id(9), displayName: "Ava Chen", isJunior: false },
        kind: "catalog-session" as const,
        title: "Morning skills class",
        checkedInAt: new Date(now.getTime() - 6 * 60_000).toISOString(),
        overridden: false,
        role: "player" as const,
      },
      {
        id: id(302),
        person: { id: id(10), displayName: "Leo M.", isJunior: true },
        kind: "catalog-session" as const,
        title: "Juniors after-school class",
        checkedInAt: new Date(now.getTime() - 14 * 60_000).toISOString(),
        overridden: false,
        role: "player" as const,
      },
    ],
  };
}

export function demoCheckInSearch(query: string) {
  const wanted = query.trim().toLowerCase();
  return {
    people: demoCheckInPeople
      .filter((person) => person.displayName.toLowerCase().includes(wanted))
      .map((person) => ({
        id: person.id,
        displayName: person.displayName,
        isJunior: person.isJunior,
      })),
  };
}
