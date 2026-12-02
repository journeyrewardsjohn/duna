/**
 * Location-aware arrival (ARRIVAL): the rules the server and both apps share.
 * Pure: no clock, no device, no database. docs/product/arrival.md is the
 * reference for every number here.
 */

export interface GeoPoint {
  readonly latitude: number;
  readonly longitude: number;
}

/** Great-circle distance in whole metres. */
export function geoDistanceMeters(from: GeoPoint, to: GeoPoint): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const latitudeDelta = radians(to.latitude - from.latitude);
  const longitudeDelta = radians(to.longitude - from.longitude);
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(radians(from.latitude)) *
      Math.cos(radians(to.latitude)) *
      Math.sin(longitudeDelta / 2) ** 2;
  return Math.round(
    6_371_000 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine)),
  );
}

/* ------------------------------------------------------------ evidence */

/** What a position must be to count as "at the place". */
export const ARRIVAL_EVIDENCE = {
  /** Older than this and the phone may have moved on. */
  maxAgeSeconds: 120,
  /** A phone clock a little ahead is tolerated. */
  maxAheadSeconds: 30,
  /** A position vaguer than this says nothing about a 150 m circle. */
  maxAccuracyMeters: 100,
} as const;

export const ARRIVAL_RADIUS_DEFAULT_METERS = 150;

export interface ArrivalEvidence extends GeoPoint {
  readonly accuracyMeters: number;
  /** When the phone took the position (ISO). */
  readonly capturedAt: string;
}

export interface ArrivalPlace extends GeoPoint {
  readonly id: string;
}

export type ArrivalEvidenceVerdict =
  | { readonly ok: true; readonly placeId: string }
  | {
      readonly ok: false;
      /**
       * `stale`: too old (or from the future). `vague`: the phone was not
       * sure enough. `far`: not within the radius of any place. `unmapped`:
       * the club's places have no map position to compare with.
       */
      readonly reason: "stale" | "vague" | "far" | "unmapped";
    };

/**
 * Whether a reported position puts the phone at one of the places. The
 * nearest place within the radius wins. This is a convenience check, not
 * proof: a phone can be told to report any position (see the doc).
 */
export function judgeArrivalEvidence(input: {
  readonly evidence: ArrivalEvidence;
  readonly places: readonly ArrivalPlace[];
  readonly radiusMeters: number;
  readonly now: Date;
}): ArrivalEvidenceVerdict {
  const captured = Date.parse(input.evidence.capturedAt);
  const age = (input.now.getTime() - captured) / 1000;
  if (
    !Number.isFinite(captured) ||
    age > ARRIVAL_EVIDENCE.maxAgeSeconds ||
    age < -ARRIVAL_EVIDENCE.maxAheadSeconds
  ) {
    return { ok: false, reason: "stale" };
  }
  if (input.evidence.accuracyMeters > ARRIVAL_EVIDENCE.maxAccuracyMeters) {
    return { ok: false, reason: "vague" };
  }
  if (input.places.length === 0) return { ok: false, reason: "unmapped" };
  const nearest = input.places
    .map((place) => ({
      id: place.id,
      meters: geoDistanceMeters(input.evidence, place),
    }))
    .sort(
      (left, right) =>
        left.meters - right.meters || left.id.localeCompare(right.id),
    )[0]!;
  return nearest.meters <= input.radiusMeters
    ? { ok: true, placeId: nearest.id }
    : { ok: false, reason: "far" };
}

/* ----------------------------------------------------------------- ETA */

/** The only values an ETA may take: never an exact figure. */
export const ARRIVAL_ETA_BUCKETS = [5, 10, 15, 20, 30, 45, 60] as const;
export type ArrivalEtaBucket = (typeof ARRIVAL_ETA_BUCKETS)[number];

/** ETA sharing starts this long before a commitment starts. */
export const ARRIVAL_ETA_HORIZON_MINUTES = 60;
/** Further away than this and nothing is said ("no signal"). */
export const ARRIVAL_ETA_MAX_MINUTES = 75;
/** Moved less than this since the last report: not travelling, say nothing. */
export const ARRIVAL_TRAVEL_MIN_METERS = 250;

/**
 * A rough door-to-door time from a straight-line distance: the last stretch
 * on foot, the rest at town driving speed with a few minutes to park. An
 * estimate on the phone, so no position leaves it to be routed.
 */
export function travelMinutesEstimate(distanceMeters: number): number {
  if (!Number.isFinite(distanceMeters) || distanceMeters <= 0) return 0;
  const walking = Math.min(distanceMeters, 650);
  const driving = Math.max(0, distanceMeters - walking);
  const seconds = walking / 1.25 + driving / 8.9 + (driving > 0 ? 240 : 0);
  return Math.max(1, Math.round(seconds / 60));
}

/** The bucket at or above the estimate; nothing beyond the maximum. */
export function etaBucket(minutes: number): ArrivalEtaBucket | undefined {
  if (!Number.isFinite(minutes) || minutes > ARRIVAL_ETA_MAX_MINUTES) {
    return undefined;
  }
  return (
    ARRIVAL_ETA_BUCKETS.find((bucket) => minutes <= bucket) ??
    ARRIVAL_ETA_BUCKETS.at(-1)!
  );
}

export type EtaReport =
  | { readonly status: "arrived" }
  | { readonly status: "on-the-way"; readonly etaMinutes: ArrivalEtaBucket };

/**
 * What the phone should tell the server about one commitment, or nothing.
 * Nothing when: sharing is off, the start is further off than the horizon,
 * it has ended, the phone has not moved since the last report (not
 * travelling), it is too far to give a sensible figure, or the answer is the
 * same as the last one sent.
 */
export function planEtaReport(input: {
  readonly shareEta: boolean;
  readonly now: Date;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly distanceMeters: number;
  readonly radiusMeters: number;
  /** Metres moved since the position of the last report, when known. */
  readonly movedMeters?: number;
  readonly last?: EtaReport;
}): EtaReport | undefined {
  if (!input.shareEta) return undefined;
  const now = input.now.getTime();
  if (now >= Date.parse(input.endsAt)) return undefined;
  if (now < Date.parse(input.startsAt) - ARRIVAL_ETA_HORIZON_MINUTES * 60_000) {
    return undefined;
  }
  const next: EtaReport | undefined =
    input.distanceMeters <= input.radiusMeters
      ? { status: "arrived" }
      : (() => {
          const bucket = etaBucket(travelMinutesEstimate(input.distanceMeters));
          return bucket
            ? { status: "on-the-way" as const, etaMinutes: bucket }
            : undefined;
        })();
  if (!next) return undefined;
  if (
    next.status === "on-the-way" &&
    input.movedMeters !== undefined &&
    input.movedMeters < ARRIVAL_TRAVEL_MIN_METERS
  ) {
    return undefined;
  }
  if (
    input.last &&
    input.last.status === next.status &&
    (next.status === "arrived" ||
      (input.last.status === "on-the-way" &&
        input.last.etaMinutes === next.etaMinutes))
  ) {
    return undefined;
  }
  return next;
}

/* -------------------------------------------------------- who's coming */

/**
 * `here`: checked in, or their phone says it is at the place. `on-the-way`:
 * an ETA. `no-signal`: sharing is on but nothing has been reported (not
 * travelling, or too far). `not-sharing`: sharing is off (or they have no
 * Duna account).
 */
export type ArrivalState = "here" | "on-the-way" | "no-signal" | "not-sharing";

export interface ArrivalEntry {
  readonly state: ArrivalState;
  readonly etaMinutes?: number;
  readonly name: string;
}

const STATE_ORDER: Record<ArrivalState, number> = {
  here: 0,
  "on-the-way": 1,
  "no-signal": 2,
  "not-sharing": 3,
};

/** By arrival: here, then soonest first, then no signal, then not sharing. */
export function sortArrivals<Entry extends ArrivalEntry>(
  entries: readonly Entry[],
): Entry[] {
  return [...entries].sort(
    (left, right) =>
      STATE_ORDER[left.state] - STATE_ORDER[right.state] ||
      (left.etaMinutes ?? 0) - (right.etaMinutes ?? 0) ||
      left.name.localeCompare(right.name),
  );
}

/** From this many people the summary leads and the list follows. */
export const ARRIVAL_LARGE_GROUP = 9;

export interface ArrivalSummary {
  readonly total: number;
  readonly here: number;
  readonly onTheWay: number;
  readonly noSignal: number;
  readonly notSharing: number;
  /** The soonest ETA among those on the way. */
  readonly nextMinutes?: number;
  /** "14 of 20 here, 3 on the way, next in about 5 min". */
  readonly line: string;
  readonly large: boolean;
}

export function summarizeArrivals(
  entries: readonly Pick<ArrivalEntry, "state" | "etaMinutes">[],
): ArrivalSummary {
  const count = (state: ArrivalState) =>
    entries.filter((entry) => entry.state === state).length;
  const here = count("here");
  const onTheWay = count("on-the-way");
  const etas = entries.flatMap((entry) =>
    entry.state === "on-the-way" && entry.etaMinutes !== undefined
      ? [entry.etaMinutes]
      : [],
  );
  const nextMinutes = etas.length > 0 ? Math.min(...etas) : undefined;
  const total = entries.length;
  const parts = [
    total === 0
      ? "Nobody is signed up yet"
      : here === total
        ? `All ${total} here`
        : `${here} of ${total} here`,
    ...(onTheWay > 0 ? [`${onTheWay} on the way`] : []),
    ...(nextMinutes !== undefined ? [`next in about ${nextMinutes} min`] : []),
  ];
  return {
    total,
    here,
    onTheWay,
    noSignal: count("no-signal"),
    notSharing: count("not-sharing"),
    ...(nextMinutes !== undefined ? { nextMinutes } : {}),
    line: parts.join(", "),
    large: total >= ARRIVAL_LARGE_GROUP,
  };
}

/** A Live Activity is updated at most this often. */
export const ARRIVAL_ACTIVITY_MIN_GAP_MS = 60_000;

/**
 * Whether the Lock Screen summary should be updated: only when the number
 * here or the next arrival changed, and never within a minute of the last
 * update. A held-back change is sent by the next call after the gap.
 */
export function arrivalActivityUpdateDue(input: {
  readonly last?: {
    readonly here: number;
    readonly nextMinutes?: number;
    readonly sentAt: number;
  };
  readonly next: { readonly here: number; readonly nextMinutes?: number };
  readonly now: number;
}): boolean {
  if (!input.last) return true;
  const changed =
    input.last.here !== input.next.here ||
    input.last.nextMinutes !== input.next.nextMinutes;
  return (
    changed && input.now - input.last.sentAt >= ARRIVAL_ACTIVITY_MIN_GAP_MS
  );
}

/* ---------------------------------------------------------- event desk */

export type TeamArrivalState = "here" | "on-the-way" | "not-yet";

/** A team is here when every member is; on the way when anyone still is. */
export function teamArrivalState(
  members: readonly ArrivalState[],
): TeamArrivalState {
  if (members.length > 0 && members.every((state) => state === "here")) {
    return "here";
  }
  return members.some((state) => state === "on-the-way" || state === "here")
    ? "on-the-way"
    : "not-yet";
}

export interface DivisionArrivalGroup {
  /** A pool's name, or "Round 1" for a bracket. */
  readonly name: string;
  readonly teamIds: readonly string[];
}

/** Per division: the counts, the missing teams first, and what may start. */
export function divisionArrivals<
  Team extends { readonly id: string; readonly state: TeamArrivalState },
>(input: {
  readonly teams: readonly Team[];
  readonly groups: readonly DivisionArrivalGroup[];
}) {
  const rank: Record<TeamArrivalState, number> = {
    "not-yet": 0,
    "on-the-way": 1,
    here: 2,
  };
  const stateOf = new Map(input.teams.map((team) => [team.id, team.state]));
  const count = (state: TeamArrivalState) =>
    input.teams.filter((team) => team.state === state).length;
  return {
    here: count("here"),
    onTheWay: count("on-the-way"),
    notYet: count("not-yet"),
    teams: [...input.teams].sort(
      (left, right) => rank[left.state] - rank[right.state],
    ),
    /** Every team in these pools or rounds is checked in. */
    readyToStart: input.groups
      .filter(
        (group) =>
          group.teamIds.length > 0 &&
          group.teamIds.every((id) => stateOf.get(id) === "here"),
      )
      .map((group) => group.name),
  };
}

/* ------------------------------------------------------------ switches */

export const LOCATION_SWITCHES = [
  "arrivalCheckIn",
  "shareEta",
  "nearbySuggestions",
] as const;
export type LocationSwitch = (typeof LOCATION_SWITCHES)[number];
export type LocationSwitches = Readonly<Record<LocationSwitch, boolean>>;

export const LOCATION_SWITCHES_OFF: LocationSwitches = {
  arrivalCheckIn: false,
  shareEta: false,
  nearbySuggestions: false,
};

export type LocationAgeBand = "under-13" | "teen" | "adult" | "unknown";

/**
 * Who may turn a switch on. Turning anything off is always allowed.
 *
 * - An adult decides for themselves.
 * - A junior of 13 to 17 turns arrival check-in and ETA sharing on or off
 *   themselves; nearby suggestions only a guardian turns on.
 * - Under 13: everything is off until a guardian turns it on, and nearby
 *   suggestions cannot be turned on at all.
 * - An account with no known age is treated as a junior of 13 to 17 when it
 *   is marked as a minor, as an adult otherwise.
 */
export function locationSwitchRule(input: {
  readonly ageBand: LocationAgeBand;
  readonly isMinor: boolean;
  readonly by: "self" | "guardian";
  readonly key: LocationSwitch;
  readonly value: boolean;
}):
  | { readonly allowed: true }
  | {
      readonly allowed: false;
      readonly reason: "GUARDIAN_ONLY" | "NOT_FOR_UNDER_13";
    } {
  if (!input.value) return { allowed: true };
  const band =
    input.ageBand === "unknown"
      ? input.isMinor
        ? "teen"
        : "adult"
      : input.ageBand;
  if (band === "adult") return { allowed: true };
  if (band === "under-13") {
    if (input.key === "nearbySuggestions") {
      return { allowed: false, reason: "NOT_FOR_UNDER_13" };
    }
    return input.by === "guardian"
      ? { allowed: true }
      : { allowed: false, reason: "GUARDIAN_ONLY" };
  }
  if (input.key === "nearbySuggestions" && input.by !== "guardian") {
    return { allowed: false, reason: "GUARDIAN_ONLY" };
  }
  return { allowed: true };
}

/* -------------------------------------------------------------- nearby */

/** A city-sized cell: a quarter of a degree, about 25 km north to south. */
export const NEARBY_CELL_DEGREES = 0.25;
/** Background area checks a day, at most. */
export const NEARBY_BACKGROUND_CHECKS_PER_DAY = 2;

/** The cell a position falls in: `<lat>:<lng>` in quarter degrees. */
export function nearbyCell(point: GeoPoint): string {
  const index = (value: number) => Math.floor(value / NEARBY_CELL_DEGREES);
  return `${index(point.latitude)}:${index(point.longitude)}`;
}

/** The middle of a cell: all the server ever knows of where someone is. */
export function nearbyCellCenter(cell: string): GeoPoint | undefined {
  const match = /^(-?\d{1,3}):(-?\d{1,3})$/.exec(cell);
  if (!match) return undefined;
  const latitude = (Number(match[1]) + 0.5) * NEARBY_CELL_DEGREES;
  const longitude = (Number(match[2]) + 0.5) * NEARBY_CELL_DEGREES;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return undefined;
  return { latitude, longitude };
}

/**
 * Whether the phone may send its area from the background now: at most twice
 * in a local day (opening the app always may).
 */
export function nearbyBackgroundCheckDue(input: {
  readonly today: string;
  readonly sent: readonly string[];
}): boolean {
  return (
    input.sent.filter((day) => day === input.today).length <
    NEARBY_BACKGROUND_CHECKS_PER_DAY
  );
}

/**
 * Whether to tell someone about a new area: the area differs from the last
 * one they were in, and this area was not already announced today.
 */
export function nearbyNoticeDue(input: {
  readonly cell: string;
  readonly previousCell?: string;
  readonly notifiedCell?: string;
  readonly notifiedOn?: string;
  readonly today: string;
  readonly inQuietHours: boolean;
  readonly count: number;
}): boolean {
  if (input.count <= 0 || input.inQuietHours) return false;
  if (!input.previousCell || input.previousCell === input.cell) return false;
  return !(
    input.notifiedCell === input.cell && input.notifiedOn === input.today
  );
}
