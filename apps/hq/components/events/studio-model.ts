/**
 * The event setup's pure part (H-LIVE, on H-EVENTS-2's draft): the draft a
 * director builds in six steps (what kind of event, divisions, spectators,
 * where and when, registration, review and readiness), what it sends to
 * `operator.createEventDraft` / `updateEventDraft`, what each step still
 * needs, the summary of what will be created and the words that say what
 * publishing makes public. The format preview is in `studio-format.ts`, the
 * schedule preview in `studio-schedule.ts`, the readiness list in
 * `studio-readiness.ts`.
 *
 * No prices are invented: a division's fee and a ticket's price start
 * empty and must be set (free is a choice: 0). Nothing here talks to the
 * server or the browser; `event-studio.tsx` does.
 */
import type { KobCompetitionConfig, KobStageConfig } from "@duna/core";

import type { StudioLive } from "./studio-live";

export type StudioKind = "tournament" | "league";
export type LocationMode = "venue" | "address" | "online";
export type TeamFormat =
  "solo" | "doubles" | "three-person" | "four-person" | "six-person";
export type Surface = "sand" | "grass" | "water" | "indoor-sand";
export type Gender = "mens" | "womens" | "coed" | "open";
export type CompetitionFormat =
  | "kob-qob"
  | "single-elimination"
  | "double-elimination-true"
  | "double-elimination-crossover";
export type Seeding =
  | "first-come"
  | "sand-rating-score"
  | "sand-rating-best-8"
  | "sand-rating-ttm"
  | "manual";
export type Weekday =
  | "monday"
  | "tuesday"
  | "wednesday"
  | "thursday"
  | "friday"
  | "saturday"
  | "sunday";

export const WEEKDAYS: readonly Weekday[] = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
];

export type StudioStep =
  "kind" | "divisions" | "spectators" | "place" | "registration" | "review";

export const STUDIO_STEPS: readonly {
  readonly id: StudioStep;
  /** The short name in the step list. */
  readonly title: string;
  /** The step's own heading: what the person decides here. */
  readonly heading: string;
  readonly description: string;
}[] = [
  {
    id: "kind",
    title: "Kind and format",
    heading: "What kind of event",
    description: "Its name, how it is played and what the public page says.",
  },
  {
    id: "divisions",
    title: "Divisions",
    heading: "Divisions",
    description: "Who plays, how many, and each entry fee.",
  },
  {
    id: "spectators",
    title: "Spectators",
    heading: "Spectators",
    description: "Free to watch, or tickets.",
  },
  {
    id: "place",
    title: "Where and when",
    heading: "Where and when",
    description: "The place, the courts in play, the dates and daily hours.",
  },
  {
    id: "registration",
    title: "Registration",
    heading: "Registration",
    description: "When entries open and close, waivers, waitlist and refunds.",
  },
  {
    id: "review",
    title: "Review",
    heading: "Review and readiness",
    description: "What is missing, what becomes public, then publish.",
  },
];

export const TEAM_SIZE: Readonly<Record<TeamFormat, number>> = {
  solo: 1,
  doubles: 2,
  "three-person": 3,
  "four-person": 4,
  "six-person": 6,
};

export const TEAM_FORMAT_WORDS: Readonly<Record<TeamFormat, string>> = {
  solo: "Solo",
  doubles: "Doubles",
  "three-person": "Triples",
  "four-person": "Fours",
  "six-person": "Sixes",
};

export const FORMAT_WORDS: Readonly<Record<CompetitionFormat, string>> = {
  "kob-qob": "KOB / QOB",
  "single-elimination": "Single elimination",
  "double-elimination-true": "True double elimination",
  "double-elimination-crossover": "Crossover double elimination",
};

export const SEEDING_WORDS: Readonly<Record<Seeding, string>> = {
  "first-come": "First to pay",
  "sand-rating-score": "Sand Rating",
  "sand-rating-best-8": "Best 8 results",
  "sand-rating-ttm": "52-week peak",
  manual: "The director",
};

export const GENDER_WORDS: Readonly<Record<Gender, string>> = {
  open: "Open",
  mens: "Men's",
  womens: "Women's",
  coed: "Coed",
};

export const SURFACE_WORDS: Readonly<Record<Surface, string>> = {
  sand: "Sand",
  grass: "Grass",
  water: "Water",
  "indoor-sand": "Indoor sand",
};

export interface StudioDivision {
  /** Local key; equals `id` once saved. */
  readonly key: string;
  /** The saved division's id. */
  readonly id?: string;
  readonly name: string;
  readonly description: string;
  readonly gender: Gender;
  readonly teamFormat: TeamFormat;
  readonly surface: Surface;
  readonly minimumTeams: number;
  readonly maximumTeams: number;
  readonly format: CompetitionFormat;
  readonly kob?: KobCompetitionConfig;
  readonly poolPlay: {
    readonly enabled: boolean;
    readonly teamsPerPool: number;
    readonly format: "full" | "olympic-crossover";
    readonly teamsAdvancing: number;
  };
  readonly seeding: Seeding;
  readonly priceBasis: "per-person" | "per-team";
  /** Minor units; null until the director sets it (0 is free). */
  readonly feeMinor: number | null;
  readonly rating: {
    readonly enabled: boolean;
    readonly minimum: number | null;
    readonly maximum: number | null;
  };
  readonly age: {
    readonly enabled: boolean;
    readonly minimum: number | null;
    readonly maximum: number | null;
  };
  /** From the saved event: entries, paid entries and what they lock. */
  readonly entered: number;
  readonly paid: number;
  readonly removalLocked: boolean;
  readonly teamFormatLocked: boolean;
  readonly competitionLocked: boolean;
  /** The fee people already paid, when entries exist. */
  readonly savedFeeMinor?: number;
}

export interface StudioTicket {
  readonly key: string;
  readonly id?: string;
  readonly name: string;
  readonly description: string;
  readonly priceMinor: number | null;
  readonly quantity: number | null;
  readonly waitlistEnabled: boolean;
  readonly approvalRequired: boolean;
  readonly availableOnline: boolean;
  readonly availableInPerson: boolean;
  /**
   * The sales window, as wall times in the event's zone. Empty (or absent,
   * in a draft kept before the fields existed): on sale until the event.
   */
  readonly salesStartsAt?: string;
  readonly salesEndsAt?: string;
  readonly sold: number;
  readonly hasHistory: boolean;
  readonly savedPriceMinor?: number;
}

export interface StudioFeature {
  readonly id: string;
  readonly kind: "guest" | "activity" | "sponsor";
  readonly title: string;
  readonly description: string;
  readonly personId?: string;
}

export interface StudioPolicy {
  readonly id: string;
  readonly kind: "policy" | "waiver";
  readonly title: string;
  readonly markdown: string;
  readonly required: boolean;
  readonly requireFullScroll: boolean;
  readonly waiverDocumentId?: string;
  readonly waiverVersionId?: string;
  readonly waiverContentHash?: string;
}

export interface StudioRules {
  readonly waitlistEnabled: boolean;
  readonly approvalRequired: boolean;
  readonly refundPolicyMode: "refundable" | "non-refundable";
  readonly freeCancellationHours: number;
  readonly allowLateCancellation: boolean;
  readonly bookingOpensDays: number;
  readonly bookingClosesMinutes: number;
  readonly autoCancelLowAttendance: boolean;
  readonly minimumAttendance: number;
}

export interface StudioRecurrence {
  readonly interval: "weekly" | "biweekly";
  readonly days: readonly {
    readonly day: Weekday;
    readonly startsAt: string;
    readonly endsAt: string;
  }[];
  readonly substitutesAllowed: boolean;
  readonly substituteApprovalRequired: boolean;
  readonly teamAssignment: "signup" | "rating-balanced" | "manual";
}

export type DraftStatus =
  "new" | "draft" | "published" | "registration-open" | "live" | "weather-hold";

export interface StudioDraft {
  readonly version: 1;
  /** The saved event, once there is one. */
  readonly sessionId?: string;
  readonly status: DraftStatus;
  readonly kind: StudioKind;
  /** The kind can't change once anyone entered. */
  readonly kindLocked: boolean;
  readonly title: string;
  readonly shortSummary: string;
  readonly description: string;
  readonly media?: {
    readonly kind: "image" | "video";
    readonly url: string;
    readonly alt?: string;
  };
  readonly location: {
    readonly mode: LocationMode;
    readonly venueId: string;
    readonly venueName: string;
    readonly address: string;
    readonly googlePlaceId?: string;
    readonly latitude?: number;
    readonly longitude?: number;
    readonly onlineUrl: string;
    readonly courtIds: readonly string[];
    /** Courts named by hand (address mode), comma separated. */
    readonly courtNames: string;
  };
  readonly timeZone: string;
  /** "2026-12-05T09:00" in the place's time. */
  readonly startsAt: string;
  readonly endsAt: string;
  readonly registrationClosesAt: string;
  readonly divisions: readonly StudioDivision[];
  readonly tickets: readonly StudioTicket[];
  readonly features: readonly StudioFeature[];
  readonly policies: readonly StudioPolicy[];
  readonly rules: StudioRules;
  readonly recurrence: StudioRecurrence;
  /** Paid registrations that keep their price (published events). */
  readonly paidRegistrations: number;
  /**
   * Who can enter, who may keep score and prize money (`studio-live.ts`).
   * Absent until the person changes one, or the saved event's are loaded.
   */
  readonly live?: StudioLive;
}

export interface StudioVenue {
  readonly id: string;
  readonly name: string;
  readonly timezone: string;
  readonly courts: readonly { readonly id: string; readonly name: string }[];
}

/* ───────────────────────────── KOB / QOB ───────────────────────────── */

function kobStage(
  id: string,
  name: string,
  overrides: Partial<KobStageConfig> = {},
): KobStageConfig {
  return {
    id,
    name,
    format: "partner-rotation",
    scoringMode: "rally-points",
    setsToWin: 1,
    pointsToWin: 21,
    winBy: 2,
    poolSize: 4,
    advanceCount: 2,
    eliminationCount: 0,
    guaranteedGames: 3,
    carryPoints: false,
    ...overrides,
  };
}

/** Individuals: rotating-partner pools, best players move on. */
export function individualKob(): KobCompetitionConfig {
  return {
    entryMode: "individual",
    balanceByRating: true,
    avoidRepeatOpponents: true,
    stages: [
      kobStage("kob-round-1", "Round 1", { advanceCount: 8 }),
      kobStage("kob-final", "Final", { advanceCount: 1 }),
    ],
  };
}

/** Fixed teams: timed survival heats, the last teams eliminated each round. */
export function teamKob(): KobCompetitionConfig {
  const heat = (id: string, name: string, poolSize: number, advance: number) =>
    kobStage(id, name, {
      format: "timed-elimination",
      scoringMode: "timed-total",
      durationMinutes: 15,
      poolSize,
      advanceCount: advance,
      eliminationCount: Math.max(0, poolSize - advance),
      guaranteedGames: 1,
    });
  return {
    entryMode: "team",
    balanceByRating: true,
    avoidRepeatOpponents: true,
    stages: [
      heat("kob-round-1", "Round 1", 5, 4),
      heat("kob-round-2", "Round 2", 4, 3),
      heat("kob-final", "Final", 3, 1),
    ],
  };
}

/** A new round at the end, shaped like the rounds already there. */
export function addKobStage(
  config: KobCompetitionConfig,
  name: string,
): KobCompetitionConfig {
  const last = config.stages.at(-1);
  const id = `kob-stage-${config.stages.length + 1}-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  const stage =
    config.entryMode === "team"
      ? kobStage(id, name, {
          format: "timed-elimination",
          scoringMode: "timed-total",
          durationMinutes: last?.durationMinutes ?? 15,
          poolSize: Math.max(2, last?.advanceCount ?? 2),
          advanceCount: 1,
          eliminationCount: Math.max(0, (last?.advanceCount ?? 2) - 1),
          guaranteedGames: 1,
        })
      : kobStage(id, name, { advanceCount: 1 });
  return { ...config, stages: [...config.stages, stage] };
}

/**
 * Fits each round's numbers to the field: a round can't advance more than
 * entered it, and a round that leads to another keeps enough to play.
 */
export function fitKobToField(
  config: KobCompetitionConfig,
  maximumEntries: number,
): KobCompetitionConfig {
  let field = maximumEntries;
  const stages = config.stages.map((stage, index) => {
    const another = index < config.stages.length - 1;
    const least = another ? (config.entryMode === "individual" ? 4 : 2) : 1;
    const advanceCount = Math.min(field, Math.max(least, stage.advanceCount));
    const next: KobStageConfig = {
      ...stage,
      format:
        config.entryMode === "individual"
          ? "partner-rotation"
          : "timed-elimination",
      scoringMode:
        config.entryMode === "individual" ? "rally-points" : "timed-total",
      ...(config.entryMode === "team"
        ? { durationMinutes: stage.durationMinutes ?? 15 }
        : {}),
      poolSize:
        config.entryMode === "individual"
          ? Math.max(4, Math.min(stage.poolSize, field))
          : field,
      advanceCount,
      eliminationCount: Math.max(0, field - advanceCount),
    };
    field = advanceCount;
    return next;
  });
  return { ...config, stages };
}

/* ───────────────────────────── Defaults ───────────────────────────── */

let counter = 0;
/** A local key for something not saved yet. */
export function localKey(prefix: string): string {
  counter += 1;
  const random =
    typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID().slice(0, 8)
      : String(counter);
  return `${prefix}-${random}-${counter}`;
}

const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const isUuid = (value: string | undefined): value is string =>
  Boolean(value && uuid.test(value));

export function newDivision(kind: StudioKind, name = "Open"): StudioDivision {
  return {
    key: localKey("division"),
    name,
    description: "",
    gender: "open",
    teamFormat: "doubles",
    surface: "sand",
    minimumTeams: 4,
    maximumTeams: 16,
    format:
      kind === "league" ? "single-elimination" : "double-elimination-true",
    poolPlay: {
      enabled: kind === "tournament",
      teamsPerPool: 4,
      format: "full",
      teamsAdvancing: 2,
    },
    seeding: kind === "league" ? "first-come" : "sand-rating-best-8",
    priceBasis: "per-team",
    feeMinor: null,
    rating: { enabled: false, minimum: null, maximum: null },
    age: { enabled: false, minimum: null, maximum: null },
    entered: 0,
    paid: 0,
    removalLocked: false,
    teamFormatLocked: false,
    competitionLocked: false,
  };
}

export function newTicket(name = "Spectator"): StudioTicket {
  return {
    key: localKey("ticket"),
    name,
    description: "",
    priceMinor: null,
    quantity: null,
    waitlistEnabled: false,
    approvalRequired: false,
    availableOnline: true,
    availableInPerson: true,
    salesStartsAt: "",
    salesEndsAt: "",
    sold: 0,
    hasHistory: false,
  };
}

/**
 * When a ticket is on sale, in a sentence: "On sale from Sat, Aug 1, 9:00 AM
 * until Sun, Aug 2, 6:00 PM." Nothing set: on sale until the event.
 */
export function ticketSalesWords(
  ticket: Pick<StudioTicket, "salesStartsAt" | "salesEndsAt">,
): string {
  const from = ticket.salesStartsAt ? wallWords(ticket.salesStartsAt) : "";
  const until = ticket.salesEndsAt ? wallWords(ticket.salesEndsAt) : "";
  if (from && until) return `On sale from ${from} until ${until}.`;
  if (from) return `On sale from ${from} until the event.`;
  if (until) return `On sale now, until ${until}.`;
  return "On sale as soon as the event is published, until the event.";
}

export const defaultRules: StudioRules = {
  waitlistEnabled: true,
  approvalRequired: false,
  refundPolicyMode: "refundable",
  freeCancellationHours: 24,
  allowLateCancellation: false,
  bookingOpensDays: 90,
  bookingClosesMinutes: 60,
  autoCancelLowAttendance: false,
  minimumAttendance: 4,
};

const pad = (value: number) => String(value).padStart(2, "0");

/** A wall time `days` from today at `hour`, in the place's time zone. */
export function wallTimeAhead(
  nowMs: number,
  timeZone: string,
  days: number,
  hour: number,
): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(nowMs + days * 86_400_000));
  const get = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "01";
  return `${get("year")}-${get("month")}-${get("day")}T${pad(hour)}:00`;
}

const wallPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
export const isWallTime = (value: string) => wallPattern.test(value);

export interface Prefill {
  readonly kind?: StudioKind;
  readonly title?: string;
  readonly summary?: string;
  readonly venue?: string;
  readonly starts?: string;
}

/** The public site's starter (`?type=&title=&summary=&venue=&starts=`), cleaned. */
export function prefillFrom(query: {
  readonly type?: string;
  readonly title?: string;
  readonly summary?: string;
  readonly venue?: string;
  readonly starts?: string;
}): Prefill {
  const clean = (value: string | undefined, max: number) => {
    const text = value?.replace(/\s+/g, " ").trim();
    return text ? text.slice(0, max) : undefined;
  };
  const title = clean(query.title, 140);
  const summary = clean(query.summary, 180);
  const venue = clean(query.venue, 160);
  const starts =
    query.starts && isWallTime(query.starts) ? query.starts : undefined;
  return {
    ...(query.type === "league"
      ? { kind: "league" as const }
      : query.type === "tournament"
        ? { kind: "tournament" as const }
        : {}),
    ...(title ? { title } : {}),
    ...(summary ? { summary } : {}),
    ...(venue ? { venue } : {}),
    ...(starts ? { starts } : {}),
  };
}

export const hasPrefill = (prefill: Prefill) =>
  Boolean(prefill.title || prefill.summary || prefill.venue || prefill.starts);

/** A new event: the club's first place, two weeks out, one Open division. */
export function newDraft(input: {
  readonly prefill: Prefill;
  readonly venues: readonly StudioVenue[];
  readonly timeZone: string;
  readonly nowMs: number;
}): StudioDraft {
  const { prefill, venues } = input;
  const kind = prefill.kind ?? "tournament";
  const venue = prefill.venue ? undefined : venues[0];
  const timeZone = venue?.timezone ?? input.timeZone;
  const startsAt =
    prefill.starts ?? wallTimeAhead(input.nowMs, timeZone, 14, 9);
  const endsAt = `${startsAt.slice(0, 10)}T17:00`;
  return {
    version: 1,
    status: "new",
    kind,
    kindLocked: false,
    title: prefill.title ?? "",
    shortSummary: prefill.summary ?? "",
    description: "",
    location: {
      mode: venue ? "venue" : "address",
      venueId: venue?.id ?? "",
      venueName: venue?.name ?? prefill.venue ?? "",
      address: "",
      onlineUrl: "",
      courtIds: [],
      courtNames: "",
    },
    timeZone,
    startsAt,
    endsAt: endsAt > startsAt ? endsAt : startsAt,
    registrationClosesAt: "",
    divisions: [newDivision(kind)],
    tickets: [],
    features: [],
    policies: [],
    rules: defaultRules,
    recurrence: {
      interval: "weekly",
      days: [{ day: "monday", startsAt: "18:00", endsAt: "21:00" }],
      substitutesAllowed: true,
      substituteApprovalRequired: true,
      teamAssignment: "signup",
    },
    paidRegistrations: 0,
  };
}

/** The editor shape `operator.eventDraft` answers (structural, so this file needs no API import). */
export interface DraftEditorLike {
  readonly id: string;
  readonly status: Exclude<DraftStatus, "new">;
  readonly title: string;
  readonly shortSummary?: string;
  readonly description?: string;
  readonly kind: StudioKind;
  readonly media: readonly {
    readonly kind: "image" | "video";
    readonly url: string;
    readonly alt?: string;
  }[];
  readonly location: {
    readonly mode: LocationMode;
    readonly venueId?: string;
    readonly venueName: string;
    readonly address?: string;
    readonly googlePlaceId?: string;
    readonly latitude?: number;
    readonly longitude?: number;
    readonly onlineUrl?: string;
    readonly courtIds: readonly string[];
    readonly courtNames?: readonly string[];
  };
  readonly timezone: string;
  readonly localStartsAt: string;
  readonly localEndsAt: string;
  readonly localRegistrationClosesAt?: string;
  readonly divisions: readonly {
    readonly id: string;
    readonly name: string;
    readonly description?: string;
    readonly minimumTeams: number;
    readonly maximumTeams: number;
    readonly teamFormat: TeamFormat;
    readonly surface: Surface;
    readonly gender: Gender;
    readonly priceBasis: "per-person" | "per-team";
    readonly priceMinor: number;
    readonly ratingEnabled: boolean;
    readonly ratingMinimum?: number;
    readonly ratingMaximum?: number;
    readonly ageEnabled: boolean;
    readonly ageMinimum?: number;
    readonly ageMaximum?: number;
    readonly tournamentFormat: CompetitionFormat;
    readonly kobConfig?: KobCompetitionConfig;
    readonly poolPlay: StudioDivision["poolPlay"];
    readonly seeding: Seeding;
    readonly activeRegistrationCount: number;
    readonly paidRegistrationCount: number;
    readonly removalLocked: boolean;
    readonly teamFormatLocked: boolean;
    readonly competitionLocked: boolean;
  }[];
  readonly tickets: readonly {
    readonly id: string;
    readonly name: string;
    readonly description?: string;
    readonly priceMinor: number;
    readonly quantity?: number;
    readonly waitlistEnabled: boolean;
    readonly approvalRequired: boolean;
    readonly availableOnline: boolean;
    readonly availableInPerson: boolean;
    readonly localSalesStartsAt?: string;
    readonly localSalesEndsAt?: string;
    readonly soldCount: number;
    readonly hasHistory: boolean;
  }[];
  readonly features: readonly {
    readonly id: string;
    readonly kind: "guest" | "activity" | "sponsor";
    readonly title: string;
    readonly description?: string;
    readonly personId?: string;
  }[];
  readonly policies: readonly StudioPolicy[];
  readonly smartRules: StudioRules;
  readonly recurrence?: StudioRecurrence;
  readonly pricingProtection: {
    readonly paidRegistrationCount: number;
    readonly eventTypeLocked: boolean;
  };
}

/** A saved event (draft or published) as the studio edits it. */
export function draftFromEditor(
  editor: DraftEditorLike,
  fallback: StudioDraft,
): StudioDraft {
  const media = editor.media[0];
  return {
    version: 1,
    sessionId: editor.id,
    status: editor.status,
    kind: editor.kind,
    kindLocked: editor.pricingProtection.eventTypeLocked,
    title: editor.title,
    shortSummary: editor.shortSummary ?? "",
    description: editor.description ?? "",
    ...(media
      ? {
          media: {
            kind: media.kind,
            url: media.url,
            ...(media.alt ? { alt: media.alt } : {}),
          },
        }
      : {}),
    location: {
      mode: editor.location.mode,
      venueId: editor.location.venueId ?? "",
      venueName: editor.location.venueName,
      address: editor.location.address ?? "",
      ...(editor.location.googlePlaceId
        ? { googlePlaceId: editor.location.googlePlaceId }
        : {}),
      ...(editor.location.latitude !== undefined
        ? { latitude: editor.location.latitude }
        : {}),
      ...(editor.location.longitude !== undefined
        ? { longitude: editor.location.longitude }
        : {}),
      onlineUrl: editor.location.onlineUrl ?? "",
      courtIds: [...editor.location.courtIds],
      courtNames:
        editor.location.mode === "venue"
          ? ""
          : (editor.location.courtNames ?? []).join(", "),
    },
    timeZone: editor.timezone,
    startsAt: editor.localStartsAt,
    endsAt: editor.localEndsAt,
    registrationClosesAt: editor.localRegistrationClosesAt ?? "",
    divisions: editor.divisions.map((division) => ({
      key: division.id,
      id: division.id,
      name: division.name,
      description: division.description ?? "",
      gender: division.gender,
      teamFormat: division.teamFormat,
      surface: division.surface,
      minimumTeams: division.minimumTeams,
      maximumTeams: division.maximumTeams,
      format: division.tournamentFormat,
      ...(division.kobConfig ? { kob: division.kobConfig } : {}),
      poolPlay: division.poolPlay,
      seeding: division.seeding,
      priceBasis: division.priceBasis,
      feeMinor: division.priceMinor,
      rating: {
        enabled: division.ratingEnabled,
        minimum: division.ratingMinimum ?? null,
        maximum: division.ratingMaximum ?? null,
      },
      age: {
        enabled: division.ageEnabled,
        minimum: division.ageMinimum ?? null,
        maximum: division.ageMaximum ?? null,
      },
      entered: division.activeRegistrationCount,
      paid: division.paidRegistrationCount,
      removalLocked: division.removalLocked,
      teamFormatLocked: division.teamFormatLocked,
      competitionLocked: division.competitionLocked,
      ...(division.paidRegistrationCount > 0
        ? { savedFeeMinor: division.priceMinor }
        : {}),
    })),
    tickets: editor.tickets.map((ticket) => ({
      key: ticket.id,
      id: ticket.id,
      name: ticket.name,
      description: ticket.description ?? "",
      priceMinor: ticket.priceMinor,
      quantity: ticket.quantity ?? null,
      waitlistEnabled: ticket.waitlistEnabled,
      approvalRequired: ticket.approvalRequired,
      availableOnline: ticket.availableOnline,
      availableInPerson: ticket.availableInPerson,
      salesStartsAt: ticket.localSalesStartsAt ?? "",
      salesEndsAt: ticket.localSalesEndsAt ?? "",
      sold: ticket.soldCount,
      hasHistory: ticket.hasHistory,
      ...(ticket.soldCount > 0 ? { savedPriceMinor: ticket.priceMinor } : {}),
    })),
    features: editor.features.map((feature) => ({
      id: feature.id,
      kind: feature.kind,
      title: feature.title,
      description: feature.description ?? "",
      ...(feature.personId ? { personId: feature.personId } : {}),
    })),
    policies: editor.policies.map((policy) => ({ ...policy })),
    rules: { ...editor.smartRules },
    recurrence: editor.recurrence ?? fallback.recurrence,
    paidRegistrations: editor.pricingProtection.paidRegistrationCount,
  };
}

/** Published (or further): changes are saved on purpose, with a reason. */
export const isPublished = (draft: Pick<StudioDraft, "status">) =>
  draft.status !== "new" && draft.status !== "draft";

/* ───────────────────────────── Changes ───────────────────────────── */

/** Changes a division's format, keeping the team format and KOB rules consistent. */
export function withFormat(
  division: StudioDivision,
  format: CompetitionFormat,
): StudioDivision {
  if (division.competitionLocked) return division;
  if (format === "kob-qob") {
    const kob = division.kob ?? individualKob();
    return {
      ...division,
      format,
      kob: fitKobToField(kob, division.maximumTeams),
      teamFormat: kob.entryMode === "individual" ? "solo" : "doubles",
      priceBasis: "per-person",
      poolPlay: { ...division.poolPlay, enabled: false },
    };
  }
  return {
    ...division,
    format,
    teamFormat:
      division.teamFormat === "solo" ? "doubles" : division.teamFormat,
  };
}

/** KOB entry: individuals rotate partners; fixed teams play timed heats. */
export function withKobEntry(
  division: StudioDivision,
  entryMode: "individual" | "team",
): StudioDivision {
  const kob = entryMode === "individual" ? individualKob() : teamKob();
  return {
    ...division,
    kob: fitKobToField(kob, division.maximumTeams),
    teamFormat: entryMode === "individual" ? "solo" : "doubles",
  };
}

/* ───────────────────────────── Checks ───────────────────────────── */

export interface Problem {
  readonly step: StudioStep;
  /** The field it belongs to, for focus and the error line. */
  readonly field: string;
  readonly message: string;
}

const urlPattern = /^https?:\/\/[^\s]+\.[^\s]+/i;

/** What the person must still do, per step. Empty when everything can be saved. */
export function problems(draft: StudioDraft): Problem[] {
  const list: Problem[] = [];
  const add = (step: StudioStep, field: string, message: string) =>
    list.push({ step, field, message });

  if (draft.title.trim().length < 3)
    add("kind", "title", "Give the event a name of at least 3 letters.");
  if (!draft.shortSummary.trim())
    add("kind", "shortSummary", "Add a one-line summary for the public page.");
  if (!draft.location.venueName.trim())
    add("place", "venueName", "Say where it is.");
  if (draft.location.mode === "venue" && !draft.location.venueId)
    add("place", "venueId", "Choose one of your places.");
  if (draft.location.mode === "address" && !draft.location.address.trim())
    add("place", "address", "Add the address.");
  if (
    draft.location.mode === "online" &&
    !urlPattern.test(draft.location.onlineUrl.trim())
  )
    add("place", "onlineUrl", "Add the link, starting with https://.");

  if (draft.divisions.length === 0)
    add("divisions", "divisions", "Add at least one division.");
  draft.divisions.forEach((division, index) => {
    const at = `divisions.${index}`;
    const name = division.name.trim() || `Division ${index + 1}`;
    if (!division.name.trim())
      add("divisions", `${at}.name`, `Name division ${index + 1}.`);
    if (division.feeMinor === null)
      add(
        "divisions",
        `${at}.fee`,
        `Set ${name}'s entry fee (0 if it's free).`,
      );
    if (division.maximumTeams < division.minimumTeams)
      add(
        "divisions",
        `${at}.maximumTeams`,
        `${name}: the most can't be fewer than the fewest.`,
      );
    if (
      division.rating.enabled &&
      (division.rating.minimum === null ||
        division.rating.maximum === null ||
        division.rating.maximum < division.rating.minimum)
    )
      add("divisions", `${at}.rating`, `${name}: complete the rating range.`);
    if (
      division.age.enabled &&
      (division.age.minimum === null ||
        division.age.maximum === null ||
        division.age.maximum < division.age.minimum)
    )
      add("divisions", `${at}.age`, `${name}: complete the age range.`);
    if (
      division.format !== "kob-qob" &&
      division.poolPlay.enabled &&
      division.poolPlay.teamsAdvancing > division.poolPlay.teamsPerPool
    )
      add(
        "divisions",
        `${at}.pools`,
        `${name}: more teams can't advance than play in a pool.`,
      );
    if (division.format === "kob-qob" && !division.kob?.stages.length)
      add("divisions", `${at}.kob`, `${name}: add at least one round.`);
  });

  draft.tickets.forEach((ticket, index) => {
    const at = `tickets.${index}`;
    const name = ticket.name.trim() || `Ticket ${index + 1}`;
    if (!ticket.name.trim())
      add("spectators", `${at}.name`, `Name ticket ${index + 1}.`);
    if (ticket.priceMinor === null)
      add("spectators", `${at}.price`, `Set ${name}'s price (0 if it's free).`);
    if (!ticket.availableOnline && !ticket.availableInPerson)
      add(
        "spectators",
        `${at}.channels`,
        `${name}: sell it online, at the desk or both.`,
      );
    const from = ticket.salesStartsAt ?? "";
    const until = ticket.salesEndsAt ?? "";
    if (from && !isWallTime(from))
      add(
        "spectators",
        `${at}.salesStartsAt`,
        `${name}: enter when sales start as a date and a time.`,
      );
    if (until && !isWallTime(until))
      add(
        "spectators",
        `${at}.salesEndsAt`,
        `${name}: enter when sales end as a date and a time.`,
      );
    else if (from && until && until <= from)
      add(
        "spectators",
        `${at}.salesEndsAt`,
        `${name}: sales must end after they start.`,
      );
  });
  draft.policies.forEach((policy, index) => {
    if (!policy.title.trim() || !policy.markdown.trim())
      add(
        "registration",
        `policies.${index}`,
        `${policy.kind === "waiver" ? "Waiver" : "Policy"} ${index + 1} needs a title and its text.`,
      );
  });
  draft.features.forEach((feature, index) => {
    if (!feature.title.trim())
      add("kind", `features.${index}`, `Give extra ${index + 1} a title.`);
  });
  if (draft.rules.autoCancelLowAttendance && draft.rules.minimumAttendance < 1)
    add("registration", "minimumAttendance", "Set the fewest entries to run.");

  if (!isWallTime(draft.startsAt))
    add("place", "startsAt", "Choose when it starts.");
  if (!isWallTime(draft.endsAt)) add("place", "endsAt", "Choose when it ends.");
  else if (isWallTime(draft.startsAt) && draft.endsAt <= draft.startsAt)
    add("place", "endsAt", "It has to end after it starts.");
  if (draft.registrationClosesAt) {
    if (!isWallTime(draft.registrationClosesAt))
      add(
        "registration",
        "registrationClosesAt",
        "Choose a valid date and time.",
      );
    else if (draft.registrationClosesAt > draft.startsAt)
      add(
        "registration",
        "registrationClosesAt",
        "Entries have to close before it starts.",
      );
  }
  if (draft.kind === "league") {
    if (draft.recurrence.days.length === 0)
      add("place", "recurrence", "Choose at least one day of the week.");
    draft.recurrence.days.forEach((day) => {
      if (day.endsAt <= day.startsAt)
        add(
          "place",
          `recurrence.${day.day}`,
          `${dayWord(day.day)} has to end after it starts.`,
        );
    });
  }
  // In the order of the steps, so a list of them reads front to back.
  const order = (step: StudioStep) =>
    STUDIO_STEPS.findIndex((entry) => entry.id === step);
  return list
    .map((problem, index) => ({ problem, index }))
    .sort(
      (left, right) =>
        order(left.problem.step) - order(right.problem.step) ||
        left.index - right.index,
    )
    .map(({ problem }) => problem);
}

export const problemsFor = (draft: StudioDraft, step: StudioStep) =>
  problems(draft).filter((problem) => problem.step === step);

export function dayWord(day: Weekday): string {
  return day.charAt(0).toUpperCase() + day.slice(1);
}

/* ───────────────────────────── The payload ───────────────────────────── */

const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("")
    .toUpperCase();

/**
 * What `operator.createEventDraft` / `updateEventDraft` take (without the
 * price confirmation and the idempotency key, which the action adds).
 * Call only when `problems(draft)` is empty.
 */
export function toPayload(
  draft: StudioDraft,
  context: {
    readonly venues: readonly StudioVenue[];
    readonly people: readonly { readonly id: string; readonly name: string }[];
  },
) {
  const venue = context.venues.find(
    (candidate) => candidate.id === draft.location.venueId,
  );
  const mode = draft.location.mode;
  return {
    title: draft.title.trim(),
    ...(draft.shortSummary.trim()
      ? { shortSummary: draft.shortSummary.trim() }
      : {}),
    ...(draft.description.trim()
      ? { description: draft.description.trim() }
      : {}),
    kind: draft.kind,
    media: draft.media
      ? [
          {
            id: "cover-media",
            kind: draft.media.kind,
            url: draft.media.url,
            alt: (draft.media.alt ?? (draft.shortSummary || draft.title)).slice(
              0,
              240,
            ),
          },
        ]
      : [],
    location: {
      mode,
      ...(mode === "venue" && draft.location.venueId
        ? { venueId: draft.location.venueId }
        : {}),
      venueName: draft.location.venueName.trim(),
      ...(mode === "address" && draft.location.address.trim()
        ? { address: draft.location.address.trim() }
        : {}),
      ...(mode === "address" && draft.location.googlePlaceId
        ? { googlePlaceId: draft.location.googlePlaceId }
        : {}),
      ...(mode === "address" && draft.location.latitude !== undefined
        ? { latitude: draft.location.latitude }
        : {}),
      ...(mode === "address" && draft.location.longitude !== undefined
        ? { longitude: draft.location.longitude }
        : {}),
      ...(mode === "online" && draft.location.onlineUrl.trim()
        ? { onlineUrl: draft.location.onlineUrl.trim() }
        : {}),
      courtIds: mode === "venue" ? [...draft.location.courtIds] : [],
      courtNames:
        mode === "venue"
          ? (venue?.courts ?? [])
              .filter((court) => draft.location.courtIds.includes(court.id))
              .map((court) => court.name)
          : draft.location.courtNames
              .split(",")
              .map((court) => court.trim())
              .filter(Boolean),
    },
    timezone: draft.timeZone,
    localStartsAt: draft.startsAt,
    localEndsAt: draft.endsAt,
    ...(draft.registrationClosesAt
      ? { localRegistrationClosesAt: draft.registrationClosesAt }
      : {}),
    divisions: draft.divisions.map((division) => ({
      ...(isUuid(division.id) ? { id: division.id } : {}),
      name: division.name.trim(),
      ...(division.description.trim()
        ? { description: division.description.trim() }
        : {}),
      minimumTeams: division.minimumTeams,
      maximumTeams: division.maximumTeams,
      teamFormat: division.teamFormat,
      surface: division.surface,
      gender: division.gender,
      priceBasis: division.priceBasis,
      priceMinor: division.feeMinor ?? 0,
      ratingEnabled: division.rating.enabled,
      ...(division.rating.enabled && division.rating.minimum !== null
        ? { ratingMinimum: division.rating.minimum }
        : {}),
      ...(division.rating.enabled && division.rating.maximum !== null
        ? { ratingMaximum: division.rating.maximum }
        : {}),
      ageEnabled: division.age.enabled,
      ...(division.age.enabled && division.age.minimum !== null
        ? { ageMinimum: division.age.minimum }
        : {}),
      ...(division.age.enabled && division.age.maximum !== null
        ? { ageMaximum: division.age.maximum }
        : {}),
      tournamentFormat: division.format,
      ...(division.format === "kob-qob" && division.kob
        ? { kobConfig: fitKobToField(division.kob, division.maximumTeams) }
        : {}),
      poolPlay: division.poolPlay,
      seeding: division.seeding,
    })),
    tickets: draft.tickets.map((ticket) => ({
      ...(isUuid(ticket.id) ? { id: ticket.id } : {}),
      name: ticket.name.trim(),
      ...(ticket.description.trim()
        ? { description: ticket.description.trim() }
        : {}),
      priceMinor: ticket.priceMinor ?? 0,
      ...(ticket.quantity ? { quantity: ticket.quantity } : {}),
      waitlistEnabled: ticket.waitlistEnabled,
      approvalRequired: ticket.approvalRequired,
      availableOnline: ticket.availableOnline,
      availableInPerson: ticket.availableInPerson,
      ...(ticket.salesStartsAt
        ? { localSalesStartsAt: ticket.salesStartsAt }
        : {}),
      ...(ticket.salesEndsAt ? { localSalesEndsAt: ticket.salesEndsAt } : {}),
    })),
    features: draft.features.map((feature) => {
      const person =
        feature.kind === "guest"
          ? context.people.find((entry) => entry.id === feature.personId)
          : undefined;
      return {
        id: feature.id,
        kind: feature.kind,
        title: feature.title.trim(),
        ...(feature.description.trim()
          ? { description: feature.description.trim() }
          : {}),
        ...(person
          ? { personId: person.id, personInitials: initials(person.name) }
          : {}),
      };
    }),
    policies: draft.policies.map((policy) => ({
      id: policy.id,
      kind: policy.kind,
      title: policy.title.trim(),
      markdown: policy.markdown.trim(),
      required: policy.required,
      // Waivers are read to the end before they are accepted.
      requireFullScroll:
        policy.kind === "waiver" ? true : policy.requireFullScroll,
      ...(policy.waiverDocumentId
        ? { waiverDocumentId: policy.waiverDocumentId }
        : {}),
      ...(policy.waiverVersionId
        ? { waiverVersionId: policy.waiverVersionId }
        : {}),
      ...(policy.waiverContentHash
        ? { waiverContentHash: policy.waiverContentHash }
        : {}),
    })),
    smartRules: { ...draft.rules },
    ...(draft.kind === "league"
      ? {
          recurrence: {
            ...draft.recurrence,
            days: draft.recurrence.days.map((day) => ({ ...day })),
          },
        }
      : {}),
  };
}

export type StudioPayload = ReturnType<typeof toPayload>;

/* ───────────────────────────── Words ───────────────────────────── */

export function moneyWords(minor: number | null, currency: string): string {
  if (minor === null) return "Not set";
  if (minor === 0) return "Free";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: minor % 100 === 0 ? 0 : 2,
  }).format(minor / 100);
}

export function wallWords(value: string): string {
  if (!isWallTime(value)) return "Not set";
  const [date, time] = value.split("T") as [string, string];
  const [year, month, day] = date.split("-").map(Number) as [
    number,
    number,
    number,
  ];
  const [hour, minute] = time.split(":").map(Number) as [number, number];
  // A wall time read as UTC prints back exactly as it was written.
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(Date.UTC(year, month - 1, day, hour, minute));
}

export function entryWord(division: Pick<StudioDivision, "teamFormat">) {
  return division.teamFormat === "solo" ? "players" : "teams";
}

export function feeWords(division: StudioDivision, currency: string): string {
  const fee = moneyWords(division.feeMinor, currency);
  if (division.feeMinor === null || division.feeMinor === 0) return fee;
  return `${fee} ${division.priceBasis === "per-person" ? "a player" : "a team"}`;
}

export function divisionLine(
  division: StudioDivision,
  currency: string,
): string {
  return [
    GENDER_WORDS[division.gender] === division.name
      ? undefined
      : GENDER_WORDS[division.gender],
    division.format === "kob-qob"
      ? `KOB / QOB, ${division.kob?.entryMode === "team" ? "fixed teams" : "individuals"}`
      : `${TEAM_FORMAT_WORDS[division.teamFormat]}, ${FORMAT_WORDS[division.format].toLowerCase()}${division.poolPlay.enabled ? " after pools" : ""}`,
    `up to ${division.maximumTeams} ${entryWord(division)}`,
    feeWords(division, currency),
  ]
    .filter(Boolean)
    .join(" · ");
}

export interface SummarySection {
  readonly step: StudioStep;
  readonly title: string;
  readonly lines: readonly string[];
  /** Still to do in this part. */
  readonly todo: number;
}

/** What will be created, part by part: the studio's side summary. */
export function summary(
  draft: StudioDraft,
  context: {
    readonly currency: string;
    readonly venues: readonly StudioVenue[];
  },
): SummarySection[] {
  const open = problems(draft);
  const todo = (step: StudioStep) =>
    open.filter((problem) => problem.step === step).length;
  const venue = context.venues.find(
    (candidate) => candidate.id === draft.location.venueId,
  );
  const courts =
    draft.location.mode === "venue"
      ? (venue?.courts ?? []).filter((court) =>
          draft.location.courtIds.includes(court.id),
        ).length
      : draft.location.courtNames.split(",").filter((name) => name.trim())
          .length;
  const places = draft.divisions.reduce(
    (total, division) => total + division.maximumTeams,
    0,
  );
  const waivers = draft.policies.filter((policy) => policy.kind === "waiver");
  const rules = draft.rules;
  const first = draft.divisions[0];
  return [
    {
      step: "kind",
      title: "Kind and format",
      lines: [
        `${draft.kind === "league" ? "League" : "Tournament"}: ${draft.title.trim() || "no name yet"}`,
        ...(first
          ? [
              draft.divisions.every(
                (division) =>
                  division.format === first.format &&
                  division.poolPlay.enabled === first.poolPlay.enabled,
              )
                ? first.format === "kob-qob"
                  ? "King / Queen of the Beach"
                  : `${first.poolPlay.enabled ? "Pool play into " : ""}${FORMAT_WORDS[first.format].toLowerCase()}`.replace(
                      /^./,
                      (letter) => letter.toUpperCase(),
                    )
                : "A format for each division",
            ]
          : []),
        draft.media ? "Cover picture chosen" : "No cover picture",
      ],
      todo: todo("kind"),
    },
    {
      step: "divisions",
      title: "Divisions",
      lines: [
        `${draft.divisions.length} ${draft.divisions.length === 1 ? "division" : "divisions"}, room for ${places}`,
        ...draft.divisions.map(
          (division) =>
            `${division.name.trim() || "Unnamed"}: ${feeWords(division, context.currency)}`,
        ),
      ],
      todo: todo("divisions"),
    },
    {
      step: "spectators",
      title: "Spectators",
      lines: draft.tickets.length
        ? draft.tickets.map(
            (ticket) =>
              `${ticket.name.trim() || "Unnamed ticket"}: ${moneyWords(ticket.priceMinor, context.currency)}${ticket.salesStartsAt || ticket.salesEndsAt ? `. ${ticketSalesWords(ticket)}` : ""}`,
          )
        : ["Free to watch"],
      todo: todo("spectators"),
    },
    {
      step: "place",
      title: "Where and when",
      lines: [
        draft.location.mode === "online"
          ? "Online"
          : `${draft.location.venueName.trim() || "No place yet"}${courts ? `, ${courts} ${courts === 1 ? "court" : "courts"}` : ""}`,
        `${wallWords(draft.startsAt)} to ${wallWords(draft.endsAt)}`,
        ...(draft.kind === "league"
          ? [
              `${draft.recurrence.interval === "weekly" ? "Every" : "Every other"} ${draft.recurrence.days.map((day) => dayWord(day.day)).join(", ") || "day still to choose"}`,
            ]
          : []),
      ],
      todo: todo("place"),
    },
    {
      step: "registration",
      title: "Registration",
      lines: [
        draft.registrationClosesAt
          ? `Entries close ${wallWords(draft.registrationClosesAt)}`
          : "Entries close when it starts",
        [
          rules.waitlistEnabled ? "Waitlist on" : "No waitlist",
          rules.approvalRequired ? "you approve each entry" : undefined,
        ]
          .filter(Boolean)
          .join(", "),
        rules.refundPolicyMode === "refundable"
          ? `Refunds up to ${rules.freeCancellationHours} hours before`
          : "No refunds",
        waivers.length
          ? `${waivers.length} ${waivers.length === 1 ? "waiver" : "waivers"} to accept`
          : "No waiver",
      ],
      todo: todo("registration"),
    },
  ];
}

export const isPaid = (draft: StudioDraft) =>
  draft.divisions.some((division) => (division.feeMinor ?? 0) > 0) ||
  draft.tickets.some((ticket) => (ticket.priceMinor ?? 0) > 0);

/**
 * What publishing makes public, one line each: the page, who can enter
 * for what, the tickets, what entrants accept, when entries close.
 */
export function publishWords(
  draft: StudioDraft,
  currency: string,
): readonly string[] {
  const waivers = draft.policies.filter(
    (policy) => policy.kind === "waiver" && policy.required,
  );
  const policies = draft.policies.filter(
    (policy) => policy.kind === "policy" && policy.required,
  );
  return [
    `The public page for ${draft.title.trim()} with its summary, place and dates.`,
    ...draft.divisions.map(
      (division) =>
        `${division.name.trim()}: open to enter, ${feeWords(division, currency)}, up to ${division.maximumTeams} ${entryWord(division)}.`,
    ),
    ...draft.tickets.map(
      (ticket) =>
        `${ticket.name.trim()} tickets at ${moneyWords(ticket.priceMinor, currency)}${ticket.quantity ? `, ${ticket.quantity} available` : ""}.${ticket.salesStartsAt || ticket.salesEndsAt ? ` ${ticketSalesWords(ticket)}` : ""}`,
    ),
    ...(draft.tickets.length
      ? []
      : ["Watching is free: there are no tickets."]),
    ...(waivers.length || policies.length
      ? [
          `Entrants accept ${[...waivers, ...policies].map((policy) => policy.title.trim()).join(", ")} at checkout.`,
        ]
      : []),
    draft.registrationClosesAt
      ? `Entries close ${wallWords(draft.registrationClosesAt)}.`
      : "Entries stay open until it starts.",
  ];
}

/* ───────────────────────────── Keeping it ───────────────────────────── */

export const LOCAL_DRAFT_KEY = "duna.hq.event-studio.v1";

/** A draft kept in the browser, if it is one this version can read. */
export function parseStoredDraft(
  value: string | null,
): StudioDraft | undefined {
  if (!value) return undefined;
  try {
    const parsed = JSON.parse(value) as Partial<StudioDraft> & {
      readonly savedAt?: number;
    };
    if (
      parsed.version !== 1 ||
      typeof parsed.title !== "string" ||
      !Array.isArray(parsed.divisions) ||
      !parsed.location ||
      !parsed.rules ||
      !parsed.recurrence
    ) {
      return undefined;
    }
    return parsed as StudioDraft;
  } catch {
    return undefined;
  }
}

/** Something worth offering to resume: more than an empty new event. */
export function worthResuming(draft: StudioDraft): boolean {
  return Boolean(
    draft.title.trim() ||
    draft.shortSummary.trim() ||
    draft.description.trim() ||
    draft.divisions.some((division) => division.feeMinor !== null) ||
    draft.tickets.length ||
    draft.policies.length,
  );
}

/** The brief Ask Duna gets when a director describes the event in words. */
export function askBrief(kind: StudioKind, words: string): string {
  const noun = kind === "league" ? "league" : "event";
  return [
    `Help me create a ${noun} for this club from the description below.`,
    "Use our places, courts and staff where they fit, ask me for anything missing (dates, divisions, entry fees, waivers),",
    "then propose a private event draft for me to review. Don't publish, charge or message anyone.",
    `My description: ${words.trim()}`,
  ].join(" ");
}

/**
 * The brief Ask Duna gets from one step: what the person wants there, in
 * their words, with what the step is. Duna answers in its panel; nothing
 * on the page changes unless the person changes it.
 */
export function stepBrief(
  step: StudioStep,
  draft: Pick<StudioDraft, "kind" | "title">,
  words: string,
): string {
  const entry = STUDIO_STEPS.find((candidate) => candidate.id === step);
  const noun = draft.kind === "league" ? "league" : "tournament";
  return [
    `I'm setting up a ${noun}${draft.title.trim() ? ` called "${draft.title.trim()}"` : ""} and I'm on the "${entry?.heading ?? step}" step (${entry?.description ?? ""}).`,
    "Propose what to put in this step from what I say below, using our places, courts and past events where they fit, and ask me for anything missing.",
    "Show it as a proposal for me to accept. Don't invent a price, and don't publish, charge or message anyone.",
    `What I want: ${words.trim()}`,
  ].join(" ");
}

/* ───────────────────────────── Saved ids ───────────────────────────── */

/** The draft with the ids the server gave its new divisions and tickets. */
export function withIds(
  draft: StudioDraft,
  ids: ReadonlyMap<string, string>,
): StudioDraft {
  const id = <Item extends { readonly key: string; readonly id?: string }>(
    item: Item,
  ): Item =>
    item.id || !ids.has(item.key) ? item : { ...item, id: ids.get(item.key)! };
  return {
    ...draft,
    divisions: draft.divisions.map(id),
    tickets: draft.tickets.map(id),
  };
}

/**
 * Pairs local items still without an id with what the server saved: by
 * name first, then in order among the rest. Ids already used are skipped.
 */
export function pairSavedIds(
  local: readonly {
    readonly key: string;
    readonly id?: string;
    readonly name: string;
  }[],
  saved: readonly { readonly id: string; readonly name: string }[],
): Map<string, string> {
  const used = new Set(local.flatMap((item) => (item.id ? [item.id] : [])));
  const free = saved.filter((item) => !used.has(item.id));
  const pairs = new Map<string, string>();
  const waiting = local.filter((item) => !item.id);
  for (const item of waiting) {
    const byName = free.find(
      (candidate) =>
        !pairs.has(item.key) &&
        ![...pairs.values()].includes(candidate.id) &&
        candidate.name.trim() === item.name.trim(),
    );
    if (byName) pairs.set(item.key, byName.id);
  }
  const rest = free.filter(
    (candidate) => ![...pairs.values()].includes(candidate.id),
  );
  for (const item of waiting) {
    if (pairs.has(item.key)) continue;
    const next = rest.shift();
    if (next) pairs.set(item.key, next.id);
  }
  return pairs;
}
