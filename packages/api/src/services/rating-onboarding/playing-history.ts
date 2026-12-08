/**
 * "Is this your playing history?": unclaimed player profiles Duna built from
 * imported results that may belong to the signed-in player, each with a
 * snapshot of that history, and the one reviewed claim that asks to make
 * them theirs. Shown to every new adult player, not only professionals.
 *
 * Reads only. A candidate is an active, adult, non-demo person whose claim
 * status is still "unclaimed" (or "claim-pending" on this player's own open
 * request) and who has at least one imported result. "That's me" goes
 * through `requestProfileClaim` (one request for every profile picked, so a
 * player imported twice is merged in one review); a Super Admin decides and
 * nothing is linked here.
 *
 * Nothing returned names where the results came from: event titles that
 * carry a source's name are replaced, and photos hosted by a results site
 * are dropped.
 */
import type { CompetitionLevel } from "@duna/core";
import {
  externalPlayerProfiles,
  getDatabase,
  getReadOnlyDatabase,
  importedMatches,
  importSources,
  people,
  ratings,
  workflowJobs,
} from "@duna/db";
import { and, eq, inArray, isNull, ne, notInArray, or, sql } from "drizzle-orm";
import type { ApiActor } from "../../context";
import { recordOwnBirthDate } from "../../identity";
import { assertProfileSubjectAuthority } from "../../profile-onboarding";
import { normalizePersonName } from "../../sand-data/normalize";
import { requestProfileClaim } from "../../sand-data/service";

/** At most this many cards; a longer list stops being a question. */
export const PLAYING_HISTORY_LIMIT = 6;
/** The lowest score that is still worth asking about. */
export const PLAYING_HISTORY_MIN_SCORE = 55;

export interface PlayingHistoryAnswers {
  readonly level?: CompetitionLevel | null;
  readonly yearsPlaying?: number | null;
  readonly tourIds?: readonly string[];
  readonly collegeName?: string | null;
}

/** One imported result row as the snapshot reads it. */
export interface HistoryMatchRow {
  readonly personId: string;
  readonly sourceId: string;
  readonly externalEventId: string | null;
  readonly title: string;
  readonly roundLabel: string | null;
  readonly playedAt: Date | null;
  readonly crossSourceFingerprint: string;
  readonly winnerSide: string | null;
  readonly participants: readonly {
    readonly name: string;
    readonly side: "A" | "B";
    readonly personId?: string;
  }[];
}

export interface PlayingHistoryEvent {
  readonly name: string;
  readonly date: string | null;
  readonly partner: string | null;
  readonly finish: string | null;
  readonly place: number | null;
}

export interface PlayingHistorySnapshot {
  readonly firstYear: number | null;
  readonly lastYear: number | null;
  readonly events: number;
  readonly matches: number;
  readonly wins: number;
  readonly bestFinish: {
    readonly place: number;
    readonly label: string;
    readonly event: string;
    readonly year: number | null;
  } | null;
  readonly recentEvents: PlayingHistoryEvent[];
  readonly partners: { readonly name: string; readonly events: number }[];
}

const SOURCE_WORDS =
  /\b(bvb\s*info|bvbinfo|volleyball\s*life|duna\s+legacy(\s+archive)?|12ndr)\b/i;

/** An event title fit to show: no results-site names, no raw ids. */
export function displayEventName(title: string): string {
  const trimmed = title.trim();
  if (!trimmed || SOURCE_WORDS.test(trimmed)) return "Tournament";
  return trimmed;
}

/** A photo fit to show: https only, never one hosted by a results site. */
export function displayAvatar(url: string | null | undefined): string | null {
  if (!url || !/^https:\/\//i.test(url)) return null;
  return SOURCE_WORDS.test(url.replaceAll(/[^a-z0-9]+/gi, " ")) ? null : url;
}

function ordinal(place: number): string {
  const tens = place % 100;
  if (tens >= 11 && tens <= 13) return `${place}th`;
  return `${place}${["th", "st", "nd", "rd"][place % 10] ?? "th"}`;
}

type RoundKind = "final" | "bronze" | "semi" | "quarter" | "other";

function roundKind(label: string | null): RoundKind {
  const round = (label ?? "").toLowerCase();
  if (/bronze|third|3rd/.test(round)) return "bronze";
  if (/semi/.test(round)) return "semi";
  if (/quarter/.test(round)) return "quarter";
  if (/\b(final|finals|gold|championship)\b/.test(round)) return "final";
  return "other";
}

/**
 * A finishing place from the rounds a team played at one event: the final
 * decides first or second, the bronze match third or fourth, a semifinal
 * loss third (no bronze match) and a quarterfinal loss fifth. Anything else
 * is unknown, never guessed.
 */
export function finishFromRounds(
  rounds: readonly { readonly round: string | null; readonly won: boolean }[],
): number | null {
  const kinds = rounds.map((row) => ({
    kind: roundKind(row.round),
    won: row.won,
  }));
  const final = kinds.find((row) => row.kind === "final");
  if (final) return final.won ? 1 : 2;
  const bronze = kinds.find((row) => row.kind === "bronze");
  if (bronze) return bronze.won ? 3 : 4;
  if (kinds.some((row) => row.kind === "semi" && !row.won)) return 3;
  if (kinds.some((row) => row.kind === "quarter" && !row.won)) return 5;
  return null;
}

/** The playing-history card for one person, from their imported results. */
export function playingHistorySnapshot(
  personId: string,
  rows: readonly HistoryMatchRow[],
): PlayingHistorySnapshot {
  const seen = new Set<string>();
  const events = new Map<
    string,
    {
      name: string;
      date: Date | null;
      partners: Map<string, number>;
      rounds: { round: string | null; won: boolean }[];
    }
  >();
  let matches = 0;
  let wins = 0;
  let first: number | null = null;
  let last: number | null = null;
  for (const row of rows) {
    if (row.personId !== personId) continue;
    // The same match imported from two places counts once.
    if (seen.has(row.crossSourceFingerprint)) continue;
    seen.add(row.crossSourceFingerprint);
    const me = row.participants.find((p) => p.personId === personId);
    if (!me) continue;
    const won = row.winnerSide === me.side;
    matches += 1;
    if (won) wins += 1;
    const year = row.playedAt?.getUTCFullYear() ?? null;
    if (year !== null) {
      first = first === null ? year : Math.min(first, year);
      last = last === null ? year : Math.max(last, year);
    }
    const key = `${row.sourceId}:${row.externalEventId ?? `${row.title}:${row.playedAt?.toISOString().slice(0, 10) ?? ""}`}`;
    const event = events.get(key) ?? {
      name: displayEventName(row.title),
      date: row.playedAt,
      partners: new Map<string, number>(),
      rounds: [],
    };
    if (row.playedAt && (!event.date || row.playedAt < event.date)) {
      event.date = row.playedAt;
    }
    const partner = row.participants.find(
      (p) => p.side === me.side && p !== me && p.personId !== personId,
    );
    if (partner?.name) {
      event.partners.set(
        partner.name,
        (event.partners.get(partner.name) ?? 0) + 1,
      );
    }
    event.rounds.push({ round: row.roundLabel, won });
    events.set(key, event);
  }
  const listed = [...events.values()].map((event) => {
    const partner =
      [...event.partners.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    const place = finishFromRounds(event.rounds);
    return {
      name: event.name,
      date: event.date,
      partner,
      place,
      finish: place === null ? null : ordinal(place),
    };
  });
  listed.sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0));
  const best = listed
    .filter((event) => event.place !== null)
    .sort(
      (a, b) =>
        a.place! - b.place! ||
        (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0),
    )[0];
  const partnerEvents = new Map<string, number>();
  for (const event of listed) {
    if (event.partner) {
      partnerEvents.set(
        event.partner,
        (partnerEvents.get(event.partner) ?? 0) + 1,
      );
    }
  }
  return {
    firstYear: first,
    lastYear: last,
    events: listed.length,
    matches,
    wins,
    bestFinish: best
      ? {
          place: best.place!,
          label: best.finish!,
          event: best.name,
          year: best.date?.getUTCFullYear() ?? null,
        }
      : null,
    recentEvents: listed.slice(0, 4).map((event) => ({
      name: event.name,
      date: event.date?.toISOString().slice(0, 10) ?? null,
      partner: event.partner,
      finish: event.finish,
      place: event.place,
    })),
    partners: [...partnerEvents.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 3)
      .map(([name, count]) => ({ name, events: count })),
  };
}

/** Letter-pair (Dice) similarity of two normalized names, 0 to 1. */
export function nameSimilarity(left: string, right: string): number {
  const pairs = (value: string) => {
    const text = ` ${value} `;
    const out: string[] = [];
    for (let i = 0; i < text.length - 1; i += 1) out.push(text.slice(i, i + 2));
    return out;
  };
  const a = pairs(left);
  const b = pairs(right);
  if (a.length === 0 || b.length === 0) return 0;
  const counts = new Map<string, number>();
  for (const pair of a) counts.set(pair, (counts.get(pair) ?? 0) + 1);
  let shared = 0;
  for (const pair of b) {
    const left = counts.get(pair) ?? 0;
    if (left > 0) {
      shared += 1;
      counts.set(pair, left - 1);
    }
  }
  return (2 * shared) / (a.length + b.length);
}

/**
 * How closely a candidate's names match the player's, 0 to 100: the same
 * full name 100, the same first and last name 92, a short form of the
 * first name with the same last name ("Mike" and "Michael") 80, the same
 * initial and last name 65, otherwise letter-pair similarity scaled to 70.
 */
export function nameScore(
  names: readonly string[],
  candidateNames: readonly string[],
): number {
  let best = 0;
  for (const raw of names) {
    const name = normalizePersonName(raw);
    const [first = "", ...rest] = name.split(" ");
    const last = rest.at(-1) ?? "";
    if (!first || !last) continue;
    for (const theirs of candidateNames) {
      const [theirFirst = "", ...theirRest] = theirs.split(" ");
      const theirLast = theirRest.at(-1) ?? "";
      let score = Math.round(nameSimilarity(name, theirs) * 70);
      if (theirs === name) score = 100;
      else if (theirLast === last && theirFirst === first) score = 92;
      else if (
        theirLast === last &&
        Math.min(first.length, theirFirst.length) >= 3 &&
        (first.startsWith(theirFirst) || theirFirst.startsWith(first))
      )
        score = Math.max(score, 80);
      else if (theirLast === last && theirFirst[0] === first[0])
        score = Math.max(score, 65);
      best = Math.max(best, score);
    }
  }
  return best;
}

/** Tours a candidate's results point to, from their sources and events. */
const SOURCE_TOURS: Readonly<Record<string, readonly string[]>> = {
  "avp-league": ["avp-league"],
  "avp-tournaments": ["avp-pro-tour"],
  "fivb-12ndr": ["bpt-elite16", "bpt-challenge", "bpt-futures"],
  "volleyball-world": ["bpt-elite16", "bpt-challenge", "bpt-futures"],
};

function toursFromTitles(titles: readonly string[]): string[] {
  const tours = new Set<string>();
  for (const title of titles) {
    if (/\bavp\b/i.test(title)) tours.add("avp-pro-tour");
    if (/\belite\s*16\b/i.test(title)) tours.add("bpt-elite16");
    if (/\bchallenge\b/i.test(title)) tours.add("bpt-challenge");
    if (/\bfutures\b/i.test(title)) tours.add("bpt-futures");
    if (/\b(fivb|world tour|world series)\b/i.test(title))
      tours.add("fivb-beach-world-series");
  }
  return [...tours];
}

export interface PlayingHistoryCandidate {
  readonly personId: string;
  readonly handle: string;
  readonly displayName: string;
  readonly normalizedNames: readonly string[];
  readonly avatarUrl: string | null;
  readonly hometown: string | null;
  readonly countryCode: string | null;
  readonly college: string | null;
  readonly sourceSlugs: readonly string[];
  readonly requested: boolean;
  readonly snapshot: PlayingHistorySnapshot;
  readonly eventTitles: readonly string[];
  /** The candidate's current Duna Rating, when it has one. */
  readonly rating?: number | null;
}

/** The Duna Rating from which a history counts as professional. */
export const PRO_RATING = 6;

function words(value: string | null | undefined): Set<string> {
  return new Set(
    normalizePersonName(value ?? "")
      .split(" ")
      .filter(
        (word) =>
          word.length >= 3 &&
          !["university", "college", "state", "the", "of", "at"].includes(word),
      ),
  );
}

/**
 * Orders candidates by name, then nudges by what the player already told
 * us: up to +10 when their tours show in the history, +8 for the same
 * college, +5 for the same home region, +5 when the history starts about
 * when they say they started, and -15 when it starts years before that.
 * Pure; suggestions are only ever shown, never linked.
 */
export function rankPlayingHistory(input: {
  readonly names: readonly string[];
  readonly answers: PlayingHistoryAnswers;
  readonly homeMarket?: string | null;
  readonly candidates: readonly PlayingHistoryCandidate[];
  readonly now: Date;
  readonly limit?: number;
  /** A `?claimProfile` link's profile: always kept, always first. */
  readonly pinnedPersonId?: string;
}): (PlayingHistoryCandidate & {
  readonly score: number;
  readonly tourIds: readonly string[];
})[] {
  const wantedTours = new Set(input.answers.tourIds ?? []);
  const college = words(input.answers.collegeName);
  const home = words(input.homeMarket);
  const startYear =
    input.answers.yearsPlaying === null ||
    input.answers.yearsPlaying === undefined
      ? null
      : input.now.getUTCFullYear() - input.answers.yearsPlaying;
  const pinned = (candidate: PlayingHistoryCandidate) =>
    candidate.personId === input.pinnedPersonId;
  return input.candidates
    .filter((candidate) => pinned(candidate) || candidate.snapshot.matches > 0)
    .map((candidate) => {
      const named = nameScore(input.names, candidate.normalizedNames);
      const tourIds = [
        ...new Set([
          ...candidate.sourceSlugs.flatMap((slug) => SOURCE_TOURS[slug] ?? []),
          ...toursFromTitles(candidate.eventTitles),
        ]),
      ];
      let boost = 0;
      if (tourIds.some((id) => wantedTours.has(id))) boost += 10;
      else if (input.answers.level === "professional" && tourIds.length > 0)
        boost += 4;
      const theirCollege = words(candidate.college);
      if ([...college].some((word) => theirCollege.has(word))) boost += 8;
      const theirHome = words(candidate.hometown);
      if ([...home].some((word) => theirHome.has(word))) boost += 5;
      const first = candidate.snapshot.firstYear;
      if (startYear !== null && first !== null) {
        if (first >= startYear - 2) boost += 5;
        else if (first < startYear - 5) boost -= 15;
      }
      return {
        ...candidate,
        tourIds,
        score: named === 0 ? 0 : Math.min(125, named + boost),
      };
    })
    .filter(
      (candidate) =>
        pinned(candidate) || candidate.score >= PLAYING_HISTORY_MIN_SCORE,
    )
    .sort(
      (a, b) =>
        Number(pinned(b)) - Number(pinned(a)) ||
        b.score - a.score ||
        b.snapshot.matches - a.snapshot.matches ||
        a.displayName.localeCompare(b.displayName),
    )
    .slice(0, input.limit ?? PLAYING_HISTORY_LIMIT);
}

/** Names to search by: what the player typed, display, given and legal. */
function subjectNames(
  subject: Pick<
    typeof people.$inferSelect,
    | "displayName"
    | "givenName"
    | "familyName"
    | "legalGivenName"
    | "legalFamilyName"
  >,
  typed?: string,
): string[] {
  return [
    ...new Set(
      [
        typed ?? "",
        [subject.legalGivenName, subject.legalFamilyName]
          .filter(Boolean)
          .join(" "),
        subject.displayName,
        [subject.givenName, subject.familyName].filter(Boolean).join(" "),
      ]
        .map((name) => normalizePersonName(name))
        .filter((name) => name.includes(" ")),
    ),
  ].slice(0, 4);
}

/** Profiles this player has already asked to claim and that are waiting. */
async function openClaimTargets(subjectId: string): Promise<Set<string>> {
  const jobs = await getDatabase()
    .select({ payload: workflowJobs.payload })
    .from(workflowJobs)
    .where(
      and(
        eq(workflowJobs.kind, "sand.profile-claim-review"),
        inArray(workflowJobs.status, [
          "queued",
          "review-required",
          "running",
          // A pro claim waiting for the player's ID check.
          "identity-required",
        ]),
        sql`${workflowJobs.payload} ->> 'subjectPersonId' = ${subjectId}`,
      ),
    )
    .limit(20);
  const ids = new Set<string>();
  for (const { payload } of jobs) {
    const record = payload as Record<string, unknown>;
    if (typeof record.targetPersonId === "string")
      ids.add(record.targetPersonId);
    if (Array.isArray(record.additionalTargets)) {
      for (const extra of record.additionalTargets) {
        const personId = (extra as Record<string, unknown> | null)?.personId;
        if (typeof personId === "string") ids.add(personId);
      }
    }
  }
  return ids;
}

const ADULT_YEARS = 18;

/**
 * "Is this your playing history?" for the signed-in player. Read-only:
 * the name search and the snapshots read the replica; only the check of
 * this player's own open requests reads the primary.
 */
export async function findPlayingHistory(input: {
  readonly actor: ApiActor;
  readonly name?: string;
  /**
   * A `?claimProfile=handle` link: that exact profile is always shown,
   * first, when it is claimable, whether or not the name search finds it.
   */
  readonly handle?: string;
  readonly answers?: PlayingHistoryAnswers;
  readonly now: Date;
}) {
  const subject = await assertProfileSubjectAuthority({ actor: input.actor });
  if (subject.isMinor) return { candidates: [] };
  const names = subjectNames(subject, input.name);
  if (names.length === 0 && !input.handle) return { candidates: [] };
  const surnames = [
    ...new Set(
      names
        .map((name) => name.split(" ").at(-1) ?? "")
        .filter((surname) => surname.length >= 2),
    ),
  ];
  const database = getReadOnlyDatabase();
  const adultBorn = new Date(input.now);
  adultBorn.setUTCFullYear(adultBorn.getUTCFullYear() - ADULT_YEARS);
  const requested = await openClaimTargets(subject.id);

  // Trigram (`%`) and surname matches both use the trigram index on
  // external_player_profiles.normalized_name.
  const nameFilter = or(
    ...names.map(
      (name) => sql`${externalPlayerProfiles.normalizedName} % ${name}`,
    ),
    ...surnames.map(
      (surname) =>
        sql`${externalPlayerProfiles.normalizedName} LIKE ${`% ${surname}`}`,
    ),
  );
  const columns = {
    personId: people.id,
    handle: people.handle,
    displayName: people.displayName,
    avatarUrl: people.avatarUrl,
    claimStatus: people.profileClaimStatus,
    externalName: externalPlayerProfiles.normalizedName,
    externalAvatar: externalPlayerProfiles.avatarUrl,
    hometown: externalPlayerProfiles.hometown,
    countryCode: externalPlayerProfiles.countryCode,
    college: sql<
      string | null
    >`${externalPlayerProfiles.rawProfile} ->> 'college'`,
    sourceSlug: importSources.slug,
  };
  // Claimable: another active adult's profile, not a demo, unclaimed (or
  // already requested by this player).
  const claimable = and(
    ne(people.id, subject.id),
    eq(people.status, "active"),
    eq(people.isMinor, false),
    isNull(people.demoOrganizationId),
    or(
      eq(people.profileClaimStatus, "unclaimed"),
      requested.size > 0
        ? and(
            eq(people.profileClaimStatus, "claim-pending"),
            inArray(people.id, [...requested]),
          )
        : sql`false`,
    ),
    or(
      isNull(externalPlayerProfiles.birthDate),
      sql`${externalPlayerProfiles.birthDate} <= ${adultBorn.toISOString().slice(0, 10)}`,
    ),
    or(
      isNull(people.birthDate),
      sql`${people.birthDate} <= ${adultBorn.toISOString().slice(0, 10)}`,
    ),
  );
  const searched =
    names.length > 0
      ? await database
          .select(columns)
          .from(externalPlayerProfiles)
          .innerJoin(people, eq(externalPlayerProfiles.personId, people.id))
          .innerJoin(
            importSources,
            eq(externalPlayerProfiles.sourceId, importSources.id),
          )
          .where(and(nameFilter, claimable))
          .limit(150)
      : [];
  const linked = input.handle
    ? await database
        .select(columns)
        .from(people)
        .leftJoin(
          externalPlayerProfiles,
          eq(externalPlayerProfiles.personId, people.id),
        )
        .leftJoin(
          importSources,
          eq(externalPlayerProfiles.sourceId, importSources.id),
        )
        .where(and(eq(people.handle, input.handle), claimable))
        .limit(10)
    : [];
  const pinnedId = linked[0]?.personId;
  const rows = [...linked, ...searched];

  type Grouped = Omit<PlayingHistoryCandidate, "snapshot" | "eventTitles">;
  const grouped = new Map<string, Grouped>();
  for (const row of rows) {
    const existing = grouped.get(row.personId);
    grouped.set(row.personId, {
      personId: row.personId,
      handle: row.handle,
      displayName: row.displayName,
      normalizedNames: [
        ...new Set([
          ...(existing?.normalizedNames ?? [
            normalizePersonName(row.displayName),
          ]),
          ...(row.externalName ? [row.externalName] : []),
        ]),
      ],
      avatarUrl:
        existing?.avatarUrl ??
        displayAvatar(row.avatarUrl) ??
        displayAvatar(row.externalAvatar),
      hometown: existing?.hometown ?? row.hometown,
      countryCode: existing?.countryCode ?? row.countryCode,
      college: existing?.college ?? row.college,
      sourceSlugs: [
        ...new Set([
          ...(existing?.sourceSlugs ?? []),
          ...(row.sourceSlug ? [row.sourceSlug] : []),
        ]),
      ],
      requested: requested.has(row.personId),
    });
  }
  // Read results only for the closest names.
  const shortlist = [...grouped.values()]
    .map((candidate) => ({
      candidate,
      named: nameScore(names, candidate.normalizedNames),
    }))
    .filter(
      ({ candidate, named }) => named >= 40 || candidate.personId === pinnedId,
    )
    .sort(
      (a, b) =>
        Number(b.candidate.personId === pinnedId) -
          Number(a.candidate.personId === pinnedId) || b.named - a.named,
    )
    .slice(0, 12)
    .map(({ candidate }) => candidate);
  if (shortlist.length === 0) return { candidates: [] };

  const ids = shortlist.map((candidate) => candidate.personId);
  // `participants @> [{"personId": …}]` uses the jsonb_path_ops index.
  const ratingRows = await database
    .select({ personId: ratings.personId, display: ratings.display })
    .from(ratings)
    .where(
      and(inArray(ratings.personId, ids), eq(ratings.discipline, "beach-2s")),
    );
  const matchRows = await database
    .select({
      sourceId: importedMatches.sourceId,
      externalEventId: importedMatches.externalEventId,
      title: importedMatches.title,
      roundLabel: importedMatches.roundLabel,
      playedAt: importedMatches.playedAt,
      crossSourceFingerprint: importedMatches.crossSourceFingerprint,
      winnerSide: importedMatches.winnerSide,
      participants: importedMatches.participants,
    })
    .from(importedMatches)
    .where(
      and(
        or(
          ...ids.map(
            (id) =>
              sql`${importedMatches.participants} @> ${JSON.stringify([{ personId: id }])}::jsonb`,
          ),
        ),
        notInArray(importedMatches.importState, [
          "duplicate",
          "excluded",
          "rejected",
        ]),
      ),
    )
    .limit(4_000);

  const candidates: PlayingHistoryCandidate[] = shortlist.map((candidate) => {
    const rowsFor: HistoryMatchRow[] = matchRows.flatMap((row) =>
      row.participants.some((p) => p.personId === candidate.personId)
        ? [{ ...row, personId: candidate.personId }]
        : [],
    );
    return {
      ...candidate,
      snapshot: playingHistorySnapshot(candidate.personId, rowsFor),
      eventTitles: [...new Set(rowsFor.map((row) => row.title))],
      rating:
        ratingRows.find((row) => row.personId === candidate.personId)
          ?.display ?? null,
    };
  });
  const ranked = rankPlayingHistory({
    ...(pinnedId ? { pinnedPersonId: pinnedId } : {}),
    names,
    answers: input.answers ?? {},
    homeMarket: subject.homeMarket,
    candidates,
    now: input.now,
  });
  return {
    candidates: ranked.map((candidate) => ({
      personId: candidate.personId,
      handle: candidate.handle,
      displayName: candidate.displayName,
      avatarUrl: candidate.avatarUrl,
      region: candidate.hometown ?? candidate.countryCode ?? null,
      snapshot: candidate.snapshot,
      requested: candidate.requested,
      professional:
        candidate.tourIds.length > 0 || (candidate.rating ?? 0) >= PRO_RATING,
      strength:
        candidate.score >= 90 ? ("strong" as const) : ("possible" as const),
    })),
  };
}

/**
 * "That's me" on one or more playing histories. Fills in the legal name
 * (and the date of birth, once) the review checks, then sends ONE reviewed
 * claim for every profile picked, so a player imported twice is reviewed
 * and merged together. It never links anything: a Super Admin decides.
 */
export async function claimPlayingHistory(input: {
  readonly actor: ApiActor;
  readonly targetHandles: readonly string[];
  readonly legalGivenName?: string;
  readonly legalFamilyName?: string;
  readonly birthDate?: string;
  readonly idempotencyKey: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}) {
  const database = getDatabase();
  const subject = await assertProfileSubjectAuthority({ actor: input.actor });
  const [first, ...rest] = [...new Set(input.targetHandles)];
  if (!first) throw new Error("Choose at least one profile to claim.");
  const given = input.legalGivenName?.trim();
  const family = input.legalFamilyName?.trim();
  if (
    (given && given !== subject.legalGivenName) ||
    (family && family !== subject.legalFamilyName)
  ) {
    await database
      .update(people)
      .set({
        ...(given ? { legalGivenName: given } : {}),
        ...(family ? { legalFamilyName: family } : {}),
        updatedAt: input.now,
      })
      .where(eq(people.id, subject.id));
  }
  if (input.birthDate && !subject.birthDate) {
    await recordOwnBirthDate({
      actor: input.actor,
      birthDate: input.birthDate,
      requestId: input.requestId,
      ipAddress: input.ipAddress,
      now: input.now,
    });
  }
  return requestProfileClaim({
    actor: input.actor,
    targetHandle: first,
    additionalTargetHandles: rest,
    idempotencyKey: input.idempotencyKey,
    requestId: input.requestId,
    ipAddress: input.ipAddress,
    now: input.now,
  });
}
