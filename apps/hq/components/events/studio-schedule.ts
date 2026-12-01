/**
 * The schedule preview of the setup's "Where and when" step (H-LIVE): the
 * matches every division plays when it fills (`studio-format.ts`), placed
 * on the chosen courts inside the daily hours by the scheduler the real
 * schedule uses (`scheduleTournament`, `@duna/scheduling`). It answers
 * matches per court, first serve, the estimated finish and, when there are
 * too few courts or hours, how many matches do not fit and how many courts
 * would. Pure; nothing is saved. Match length is an estimate the person
 * types for the preview: the draft has no such field.
 */
import { scheduleTournament } from "@duna/scheduling";
import { previewMatches } from "./studio-format";
import { isWallTime, type StudioDraft, type StudioVenue } from "./studio-model";

export const DEFAULT_MATCH_MINUTES = 40;
export const DEFAULT_REST_MINUTES = 10;
/** Above this the preview is not worth the wait: it says so instead. */
export const PREVIEW_MATCH_LIMIT = 420;

export interface PreviewCourt {
  readonly id: string;
  readonly name: string;
}

/** The courts in play: the place's chosen courts, or the ones named by hand. */
export function courtsInPlay(
  draft: Pick<StudioDraft, "location">,
  venues: readonly StudioVenue[],
): PreviewCourt[] {
  if (draft.location.mode === "venue") {
    const venue = venues.find(
      (candidate) => candidate.id === draft.location.venueId,
    );
    return (venue?.courts ?? []).filter((court) =>
      draft.location.courtIds.includes(court.id),
    );
  }
  if (draft.location.mode === "address") {
    return draft.location.courtNames
      .split(",")
      .map((name) => name.trim())
      .filter(Boolean)
      .map((name, index) => ({ id: `named-${index}`, name }));
  }
  return [];
}

/* ───────────────────────── Dates and daily hours ───────────────────────── */

export interface DailyHours {
  /** "2026-12-05" */
  readonly firstDay: string;
  readonly lastDay: string;
  /** "09:00" */
  readonly from: string;
  readonly to: string;
}

/** The draft's start and end as first day, last day and the hours of each day. */
export function dailyHours(
  draft: Pick<StudioDraft, "startsAt" | "endsAt">,
): DailyHours {
  const [firstDay = "", from = ""] = draft.startsAt.split("T");
  const [lastDay = "", to = ""] = draft.endsAt.split("T");
  return { firstDay, lastDay, from, to };
}

/** Back to the two wall times the draft keeps (nothing else is stored). */
export function withDailyHours(
  hours: DailyHours,
): Pick<StudioDraft, "startsAt" | "endsAt"> {
  return {
    startsAt:
      hours.firstDay && hours.from ? `${hours.firstDay}T${hours.from}` : "",
    endsAt: hours.lastDay && hours.to ? `${hours.lastDay}T${hours.to}` : "",
  };
}

// A wall time read as UTC: arithmetic and printing stay in the place's own clock.
const instant = (wall: string) => Date.parse(`${wall}:00.000Z`);
const DAY = 86_400_000;

/** One window a day (first day's start to last day's end, each day), as wall instants. */
export function playWindows(
  draft: Pick<StudioDraft, "startsAt" | "endsAt">,
): { readonly startsAt: number; readonly endsAt: number }[] {
  if (!isWallTime(draft.startsAt) || !isWallTime(draft.endsAt)) return [];
  const start = instant(draft.startsAt);
  const end = instant(draft.endsAt);
  if (!(end > start)) return [];
  const hours = dailyHours(draft);
  if (hours.firstDay === hours.lastDay || hours.to <= hours.from) {
    return [{ startsAt: start, endsAt: end }];
  }
  const windows: { startsAt: number; endsAt: number }[] = [];
  const length = instant(`${hours.firstDay}T${hours.to}`) - start;
  for (let day = start; day <= end && windows.length < 31; day += DAY) {
    windows.push({ startsAt: day, endsAt: day + length });
  }
  return windows;
}

const clock = (ms: number, withDay: boolean) =>
  new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    ...(withDay ? { weekday: "short" } : {}),
    hour: "numeric",
    minute: "2-digit",
  }).format(ms);

/* ───────────────────────────── The preview ───────────────────────────── */

export type SchedulePreview =
  | {
      readonly state: "league" | "no-courts" | "no-hours" | "no-matches";
      readonly words: string;
    }
  | {
      readonly state: "too-large";
      readonly words: string;
      readonly total: number;
    }
  | {
      readonly state: "ok";
      readonly total: number;
      readonly placed: number;
      readonly fits: boolean;
      readonly days: number;
      readonly courts: readonly (PreviewCourt & {
        readonly matches: number;
        readonly lastEnds?: string;
      })[];
      /** "9:00 AM" */
      readonly firstServe?: string;
      /** "4:35 PM", with the day when there is more than one. */
      readonly finish?: string;
      /** One line: fits, or what does not and what would. */
      readonly words: string;
      /** Courts that would fit everything, when these do not (if found). */
      readonly courtsNeeded?: number;
    };

interface Request {
  readonly id: string;
  readonly divisionId: string;
  readonly teamIds: readonly [string, string];
  readonly durationMinutes: number;
  readonly dependsOnMatchIds: readonly string[];
}

function run(
  requests: readonly Request[],
  courts: readonly PreviewCourt[],
  windows: readonly { startsAt: number; endsAt: number }[],
  restMinutes: number,
) {
  const divisionIds = [
    ...new Set(requests.map((request) => request.divisionId)),
  ];
  return scheduleTournament({
    matches: requests,
    courtWindows: windows.flatMap((window) =>
      courts.map((court) => ({
        courtId: court.id,
        divisionIds,
        startsAt: new Date(window.startsAt).toISOString(),
        endsAt: new Date(window.endsAt).toISOString(),
      })),
    ),
    minimumRestMinutes: restMinutes,
  });
}

/**
 * Where a full field's matches land on the chosen courts. `matchMinutes`
 * and `restMinutes` are the person's estimate (not saved).
 */
export function schedulePreview(input: {
  readonly draft: StudioDraft;
  readonly venues: readonly StudioVenue[];
  readonly matchMinutes?: number;
  readonly restMinutes?: number;
}): SchedulePreview {
  const { draft } = input;
  if (draft.kind === "league") {
    return {
      state: "league",
      words:
        "A league's matches are scheduled night by night once teams are in.",
    };
  }
  const courts = courtsInPlay(draft, input.venues);
  if (courts.length === 0) {
    return {
      state: "no-courts",
      words:
        draft.location.mode === "online"
          ? "An online event has no courts to schedule."
          : "Choose the courts in play to see how the day fits.",
    };
  }
  const windows = playWindows(draft);
  if (windows.length === 0) {
    return {
      state: "no-hours",
      words: "Set the dates and daily hours to see how the day fits.",
    };
  }
  const minutes = Math.min(
    240,
    Math.max(5, Math.round(input.matchMinutes ?? DEFAULT_MATCH_MINUTES)),
  );
  const rest = Math.min(
    120,
    Math.max(0, Math.round(input.restMinutes ?? DEFAULT_REST_MINUTES)),
  );
  const requests: Request[] = draft.divisions.flatMap((division) =>
    previewMatches(division)
      .filter((match) => !match.ifNecessary)
      .map((match) => ({
        id: match.id,
        divisionId: division.key,
        teamIds: match.teams,
        durationMinutes: match.minutes ?? minutes,
        dependsOnMatchIds: match.dependsOn,
      })),
  );
  const total = requests.length;
  if (total === 0) {
    return {
      state: "no-matches",
      words: "Add a division with at least two entries to see its matches.",
    };
  }
  if (total > PREVIEW_MATCH_LIMIT) {
    return {
      state: "too-large",
      total,
      words: `About ${total} matches: too many to preview here. The real schedule is made per division after the draw.`,
    };
  }
  const result = run(requests, courts, windows, rest);
  const placed = result.matches.length;
  const fits = placed === total;
  const multiDay = windows.length > 1;
  const starts = result.matches.map((match) => Date.parse(match.startsAt));
  const ends = result.matches.map((match) => Date.parse(match.endsAt));
  const lastWindow = windows.at(-1)!;
  const courtWords = `${courts.length} ${courts.length === 1 ? "court" : "courts"}`;

  let courtsNeeded: number | undefined;
  if (!fits) {
    // The fewest courts that fit everything, up to four times these.
    let low = courts.length + 1;
    let high = Math.min(64, Math.max(low, courts.length * 4));
    const extra = (count: number) =>
      Array.from({ length: count }, (_, index) => ({
        id: `preview-${index}`,
        name: `Court ${index + 1}`,
      }));
    if (run(requests, extra(high), windows, rest).feasible) {
      while (low < high) {
        const middle = Math.floor((low + high) / 2);
        if (run(requests, extra(middle), windows, rest).feasible) high = middle;
        else low = middle + 1;
      }
      courtsNeeded = high;
    }
  }

  const missing = total - placed;
  const words = fits
    ? `All ${total} ${total === 1 ? "match fits" : "matches fit"} on ${courtWords}.`
    : `${missing} of ${total} ${total === 1 ? "match does" : "matches do"} not fit before ${clock(lastWindow.endsAt, multiDay)} on ${courtWords}.${
        courtsNeeded
          ? ` ${courtsNeeded} courts would fit them all.`
          : " More courts alone won't fit them: add hours or a day, or make the field smaller."
      }`;
  return {
    state: "ok",
    total,
    placed,
    fits,
    days: windows.length,
    courts: courts.map((court) => {
      const mine = result.matches.filter((match) => match.courtId === court.id);
      const last = mine.length
        ? Math.max(...mine.map((match) => Date.parse(match.endsAt)))
        : undefined;
      return {
        ...court,
        matches: mine.length,
        ...(last !== undefined ? { lastEnds: clock(last, multiDay) } : {}),
      };
    }),
    ...(starts.length
      ? { firstServe: clock(Math.min(...starts), multiDay) }
      : {}),
    ...(ends.length ? { finish: clock(Math.max(...ends), multiDay) } : {}),
    words,
    ...(courtsNeeded ? { courtsNeeded } : {}),
  };
}
