/**
 * Duna Rating onboarding: the few answers that set a new player's starting
 * Duna Rating (level, years, college or pro tours, Instagram), saved to the
 * player profile, then a `rating.profile-prior` workflow job for the rating
 * engine. Professionals are offered likely matches among Duna's existing pro
 * profiles; choosing one only starts the reviewed profile claim
 * (`requestProfileClaim`, then a Super Admin decides). Nothing here links a
 * profile by itself.
 *
 * Minors: no Instagram lookup, no Instagram saved, and a guardian answers for
 * a junior in their family (the same authority rule as the playing profile).
 */
import {
  normalizeProTourSelections,
  proTourById,
  type CompetitionLevel,
  type ProTourSelection,
} from "@duna/core";
import {
  auditLog,
  externalPlayerProfiles,
  getDatabase,
  getReadOnlyDatabase,
  guardianships,
  importSources,
  matches,
  people,
  ratings,
  teamMembers,
  workflowJobs,
  worldRankings,
} from "@duna/db";
import {
  and,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  ne,
  or,
  sql,
} from "drizzle-orm";
import { stableHash } from "../../canonical";
import type { ApiActor } from "../../context";
import { recordOwnBirthDate } from "../../identity";
import { assertProfileSubjectAuthority } from "../../profile-onboarding";
import { normalizePersonName } from "../../sand-data/normalize";
import { requestProfileClaim } from "../../sand-data/service";
import { cachedInstagramProfile, normalizeInstagramHandle } from "./instagram";
import { universityById } from "./universities";

export const RATING_PROFILE_PRIOR_JOB = "rating.profile-prior";

export class RatingOnboardingError extends Error {
  constructor(
    readonly code: "BAD_REQUEST" | "FORBIDDEN" | "NOT_FOUND",
    message: string,
  ) {
    super(message);
    this.name = "RatingOnboardingError";
  }
}

type PersonRow = typeof people.$inferSelect;

function levelOf(value: string): CompetitionLevel | null {
  return value === "professional" ||
    value === "collegiate" ||
    value === "local-tournaments" ||
    value === "pickup"
    ? value
    : null;
}

function subjectAnswers(person: PersonRow, self: boolean) {
  const minor = person.isMinor;
  return {
    personId: person.id,
    displayName: person.displayName,
    self,
    isMinor: minor,
    level: levelOf(person.playingExperience),
    yearsPlaying: person.yearsPlaying,
    playedIndoorPrior: person.playedIndoorPrior,
    collegeId: person.collegeId,
    collegeName: person.collegeName,
    proTours: normalizeProTourSelections(person.proTours ?? []),
    instagram:
      minor || !person.instagramHandle
        ? null
        : {
            handle: person.instagramHandle,
            profile: person.instagramProfile ?? null,
            confirmedAt: person.instagramConfirmedAt?.toISOString() ?? null,
          },
    experienceSummary: person.experienceSummary,
    onboardingStatus: person.profileOnboardingStatus,
    profileClaimStatus: person.profileClaimStatus,
    legalGivenName: person.legalGivenName,
    legalFamilyName: person.legalFamilyName,
    hasBirthDate: Boolean(person.birthDate),
  };
}

export type RatingOnboardingSubject = ReturnType<typeof subjectAnswers>;

/** The signed-in player and any junior they answer for, with saved answers. */
export async function loadRatingOnboardingState(input: {
  readonly actor: ApiActor;
}): Promise<{ readonly subjects: RatingOnboardingSubject[] }> {
  const database = getDatabase();
  const me = await database.query.people.findFirst({
    where: eq(people.id, input.actor.personId),
  });
  if (!me) {
    throw new RatingOnboardingError("NOT_FOUND", "Your profile was not found.");
  }
  const juniors =
    input.actor.ageBand === "adult"
      ? await database
          .select({ person: people })
          .from(guardianships)
          .innerJoin(people, eq(guardianships.minorId, people.id))
          .where(
            and(
              eq(guardianships.guardianId, me.id),
              inArray(guardianships.reviewStatus, ["pending", "verified"]),
              eq(people.status, "active"),
            ),
          )
      : [];
  return {
    subjects: [
      subjectAnswers(me, true),
      ...juniors.map((row) => subjectAnswers(row.person, false)),
    ],
  };
}

export interface DunaRatingAnswers {
  readonly level?: CompetitionLevel | null;
  readonly yearsPlaying?: number | null;
  readonly playedIndoorPrior?: boolean | null;
  readonly collegeId?: string | null;
  readonly proTours?: readonly { readonly tourId: string }[];
  readonly instagramHandle?: string | null;
  /** The player pressed "That's me" on the looked-up profile. */
  readonly instagramConfirmed?: boolean;
  readonly experienceSummary?: string | null;
}

/**
 * The columns a save writes. Pure, so the rules are plain: college only for
 * a college or pro answer, tours only for a pro or college answer, Instagram
 * never for a minor, and the looked-up profile only when it was confirmed.
 */
export function ratingProfileColumns(input: {
  readonly subject: Pick<
    PersonRow,
    | "isMinor"
    | "playingExperience"
    | "yearsPlaying"
    | "playedIndoorPrior"
    | "collegeId"
    | "collegeName"
    | "experienceSummary"
  >;
  readonly answers: DunaRatingAnswers;
  readonly now: Date;
  readonly instagramLookup?: (handle: string) =>
    | {
        readonly name: string | null;
        readonly avatarUrl: string | null;
        readonly followers: number | null;
        readonly following: number | null;
      }
    | undefined;
}) {
  const { subject, answers } = input;
  const level =
    answers.level === undefined
      ? levelOf(subject.playingExperience)
      : answers.level;
  const college =
    answers.collegeId && (level === "collegiate" || level === "professional")
      ? universityById(answers.collegeId)
      : undefined;
  if (answers.collegeId && !college && level === "collegiate") {
    throw new RatingOnboardingError(
      "BAD_REQUEST",
      "That college isn’t in the list. Search again and choose it from the results.",
    );
  }
  const proTours: ProTourSelection[] =
    level === "professional" || level === "collegiate"
      ? normalizeProTourSelections(answers.proTours ?? [])
      : [];
  const indoorTour = proTours.some((tour) => tour.discipline === "indoor");
  const handle =
    !subject.isMinor && answers.instagramHandle
      ? normalizeInstagramHandle(answers.instagramHandle)
      : null;
  if (answers.instagramHandle && !subject.isMinor && !handle) {
    throw new RatingOnboardingError(
      "BAD_REQUEST",
      "That doesn’t look like an Instagram handle. Use letters, numbers, dots and underscores.",
    );
  }
  const looked =
    handle && answers.instagramConfirmed
      ? input.instagramLookup?.(handle)
      : undefined;
  return {
    playingExperience: level ?? "not-set",
    yearsPlaying:
      answers.yearsPlaying === undefined
        ? subject.yearsPlaying
        : answers.yearsPlaying,
    playedIndoorPrior:
      answers.playedIndoorPrior ??
      (indoorTour || level === "collegiate" ? true : subject.playedIndoorPrior),
    collegeId: college?.id ?? null,
    collegeName: college?.name ?? null,
    proTours,
    instagramHandle: handle,
    instagramProfile: looked
      ? {
          name: looked.name,
          avatarUrl: looked.avatarUrl,
          followers: looked.followers,
          following: looked.following,
          checkedAt: input.now.toISOString(),
        }
      : null,
    instagramConfirmedAt: looked ? input.now : null,
    experienceSummary:
      answers.experienceSummary === undefined
        ? subject.experienceSummary
        : answers.experienceSummary?.trim() || null,
  };
}

async function guardianConnected(minorId: string): Promise<boolean> {
  return Boolean(
    await getDatabase().query.guardianships.findFirst({
      where: and(
        eq(guardianships.minorId, minorId),
        inArray(guardianships.reviewStatus, ["pending", "verified"]),
      ),
    }),
  );
}

/**
 * Saves the answers to the profile and queues the rating engine's
 * `rating.profile-prior` job in the same batch, so a saved profile always
 * gets its starting rating.
 */
export async function saveDunaRatingProfile(input: {
  readonly actor: ApiActor;
  readonly subjectPersonId?: string;
  readonly answers: DunaRatingAnswers;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}) {
  const database = getDatabase();
  const subject = await assertProfileSubjectAuthority(input);
  const columns = ratingProfileColumns({
    subject,
    answers: input.answers,
    now: input.now,
    instagramLookup: (handle) => cachedInstagramProfile(handle),
  });
  const status =
    subject.isMinor && !(await guardianConnected(subject.id))
      ? ("guardian-required" as const)
      : ("complete" as const);
  const jobId = crypto.randomUUID();
  await database.batch([
    database
      .update(people)
      .set({
        ...columns,
        profileOnboardingStatus: status,
        profileOnboardingCompletedAt: status === "complete" ? input.now : null,
        updatedAt: input.now,
      })
      .where(eq(people.id, subject.id)),
    database.insert(auditLog).values({
      actorPersonId: input.actor.personId,
      actorType: "person",
      action: "profile.duna-rating-onboarding.saved",
      entityType: "person",
      entityId: subject.id,
      beforeHash: stableHash({
        playingExperience: subject.playingExperience,
        yearsPlaying: subject.yearsPlaying,
        collegeId: subject.collegeId,
        proTours: subject.proTours,
        instagramHandle: subject.instagramHandle,
      }),
      afterHash: stableHash(columns),
      reason:
        subject.id === input.actor.personId
          ? "Player answered the Duna Rating onboarding questions."
          : "Connected parent or guardian answered the Duna Rating onboarding questions for a dependent.",
      traceId: input.requestId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    }),
    database.insert(workflowJobs).values({
      id: jobId,
      kind: RATING_PROFILE_PRIOR_JOB,
      idempotencyKey: `${RATING_PROFILE_PRIOR_JOB}:${subject.id}:${input.requestId}`,
      personId: subject.id,
      payload: { personId: subject.id },
      status: "queued",
      traceId: input.requestId,
      createdAt: input.now,
      updatedAt: input.now,
    }),
  ]);
  return { personId: subject.id, status, jobId };
}

/**
 * "Skip for now": nothing is saved, and the flow stops opening by itself.
 * The player can finish it later from their profile or Settings.
 */
export async function skipDunaRatingOnboarding(input: {
  readonly actor: ApiActor;
  readonly subjectPersonId?: string;
  readonly now: Date;
}) {
  const subject = await assertProfileSubjectAuthority(input);
  if (subject.profileOnboardingStatus === "not-started") {
    await getDatabase()
      .update(people)
      .set({ profileOnboardingStatus: "in-progress", updatedAt: input.now })
      .where(eq(people.id, subject.id));
  }
  return { personId: subject.id };
}

/** Import sources and the tours their results come from. */
const SOURCE_TOURS: Readonly<Record<string, readonly string[]>> = {
  "avp-league": ["avp-league"],
  "avp-tournaments": ["avp-pro-tour"],
  "fivb-12ndr": ["bpt-elite16", "bpt-challenge", "bpt-futures"],
  "volleyball-world": ["bpt-elite16", "bpt-challenge", "bpt-futures"],
};

export interface ProMatchCandidate {
  readonly personId: string;
  readonly handle: string;
  readonly displayName: string;
  readonly normalizedNames: readonly string[];
  readonly avatarUrl: string | null;
  readonly countryCode: string | null;
  readonly sourceSlugs: readonly string[];
  readonly rating: number | null;
  readonly worldRank: number | null;
  readonly claimPending: boolean;
}

/**
 * Orders likely matches: the same full name first, then surname plus a
 * first-name initial, with a boost for the tours the player picked. Pure;
 * suggestions are only ever shown, never linked.
 */
export function rankProMatches(input: {
  readonly names: readonly string[];
  readonly tourIds: readonly string[];
  readonly candidates: readonly ProMatchCandidate[];
  readonly limit?: number;
}): (ProMatchCandidate & {
  readonly score: number;
  readonly tourIds: string[];
})[] {
  const names = input.names
    .map((name) => normalizePersonName(name))
    .filter((name) => name.includes(" "));
  const wanted = new Set(input.tourIds);
  return input.candidates
    .map((candidate) => {
      let score = 0;
      for (const name of names) {
        const [first = "", ...rest] = name.split(" ");
        const last = rest.at(-1) ?? "";
        for (const theirs of candidate.normalizedNames) {
          const [theirFirst = "", ...theirRest] = theirs.split(" ");
          const theirLast = theirRest.at(-1) ?? "";
          if (theirs === name) score = Math.max(score, 100);
          else if (theirLast === last && theirFirst === first)
            score = Math.max(score, 90);
          else if (theirLast === last && theirFirst[0] === first[0])
            score = Math.max(score, 60);
          else if (theirLast === last) score = Math.max(score, 25);
        }
      }
      const tourIds = [
        ...new Set(
          candidate.sourceSlugs.flatMap((slug) => SOURCE_TOURS[slug] ?? []),
        ),
      ];
      if (score > 0 && tourIds.some((id) => wanted.has(id))) score += 15;
      return { ...candidate, score, tourIds };
    })
    .filter((candidate) => candidate.score >= 25)
    .sort(
      (a, b) =>
        b.score - a.score || (a.worldRank ?? 1e6) - (b.worldRank ?? 1e6),
    )
    .slice(0, input.limit ?? 5);
}

/** "Is this you?": likely pro profiles for the subject's name. Read-only. */
export async function suggestProMatches(input: {
  readonly actor: ApiActor;
  readonly subjectPersonId?: string;
  readonly name?: string;
  readonly tourIds?: readonly string[];
}) {
  const database = getDatabase();
  const subject = await assertProfileSubjectAuthority(input);
  const names = [
    input.name ?? "",
    subject.displayName,
    [subject.legalGivenName, subject.legalFamilyName].filter(Boolean).join(" "),
    [subject.givenName, subject.familyName].filter(Boolean).join(" "),
  ].filter((name) => normalizePersonName(name).includes(" "));
  const surnames = [
    ...new Set(
      names
        .map((name) => normalizePersonName(name).split(" ").at(-1) ?? "")
        .filter((surname) => surname.length >= 2),
    ),
  ].slice(0, 3);
  if (surnames.length === 0) return { matches: [] };

  const nameFilter = or(
    ...surnames.flatMap((surname) => [
      ilike(people.displayName, `%${surname}%`),
      ilike(externalPlayerProfiles.normalizedName, `%${surname}%`),
    ]),
  );
  const rows = await database
    .select({
      personId: people.id,
      handle: people.handle,
      displayName: people.displayName,
      avatarUrl: people.avatarUrl,
      claimStatus: people.profileClaimStatus,
      externalName: externalPlayerProfiles.normalizedName,
      externalAvatar: externalPlayerProfiles.avatarUrl,
      countryCode: externalPlayerProfiles.countryCode,
      sourceSlug: importSources.slug,
    })
    .from(people)
    .leftJoin(
      externalPlayerProfiles,
      eq(externalPlayerProfiles.personId, people.id),
    )
    .leftJoin(
      importSources,
      eq(externalPlayerProfiles.sourceId, importSources.id),
    )
    .where(
      and(
        ne(people.id, subject.id),
        eq(people.status, "active"),
        eq(people.isMinor, false),
        inArray(people.profileClaimStatus, ["unclaimed", "claim-pending"]),
        or(
          eq(people.isProfessional, true),
          eq(externalPlayerProfiles.isProfessional, true),
        ),
        nameFilter,
      ),
    )
    .limit(80);

  const grouped = new Map<string, ProMatchCandidate>();
  for (const row of rows) {
    const existing = grouped.get(row.personId);
    const names = new Set(
      existing?.normalizedNames ?? [normalizePersonName(row.displayName)],
    );
    if (row.externalName) names.add(row.externalName);
    grouped.set(row.personId, {
      personId: row.personId,
      handle: row.handle,
      displayName: row.displayName,
      normalizedNames: [...names],
      avatarUrl: existing?.avatarUrl ?? row.avatarUrl ?? row.externalAvatar,
      countryCode: existing?.countryCode ?? row.countryCode,
      sourceSlugs: [
        ...new Set([
          ...(existing?.sourceSlugs ?? []),
          ...(row.sourceSlug ? [row.sourceSlug] : []),
        ]),
      ],
      rating: null,
      worldRank: null,
      claimPending: row.claimStatus === "claim-pending",
    });
  }
  const ranked = rankProMatches({
    names,
    tourIds: input.tourIds ?? [],
    candidates: [...grouped.values()],
  });
  if (ranked.length === 0) return { matches: [] };
  const ids = ranked.map((candidate) => candidate.personId);
  const [ratingRows, rankRows, recentRows] = await Promise.all([
    database
      .select({ personId: ratings.personId, display: ratings.display })
      .from(ratings)
      .where(
        and(inArray(ratings.personId, ids), eq(ratings.discipline, "beach-2s")),
      ),
    database
      .select({
        personId: worldRankings.personId,
        rank: worldRankings.rank,
        rankingDate: worldRankings.rankingDate,
      })
      .from(worldRankings)
      .where(
        and(
          isNotNull(worldRankings.personId),
          inArray(worldRankings.personId, ids),
        ),
      )
      .orderBy(desc(worldRankings.rankingDate)),
    database
      .select({
        personId: teamMembers.personId,
        completedAt: matches.completedAt,
        won: sql<boolean>`${matches.winnerTeamId} = ${teamMembers.teamId}`,
      })
      .from(teamMembers)
      .innerJoin(
        matches,
        or(
          eq(matches.teamAId, teamMembers.teamId),
          eq(matches.teamBId, teamMembers.teamId),
        ),
      )
      .where(
        and(
          inArray(teamMembers.personId, ids),
          isNotNull(matches.completedAt),
          isNotNull(matches.winnerTeamId),
        ),
      )
      .orderBy(desc(matches.completedAt))
      .limit(ids.length * 20),
  ]);
  return {
    matches: ranked.map((candidate) => {
      const recent = recentRows
        .filter((row) => row.personId === candidate.personId)
        .slice(0, 10);
      const rank = rankRows.find((row) => row.personId === candidate.personId);
      return {
        personId: candidate.personId,
        handle: candidate.handle,
        displayName: candidate.displayName,
        avatarUrl: candidate.avatarUrl,
        countryCode: candidate.countryCode,
        tours: candidate.tourIds.flatMap((id) => {
          const tour = proTourById(id);
          return tour ? [{ id: tour.id, shortName: tour.shortName }] : [];
        }),
        rating:
          ratingRows.find((row) => row.personId === candidate.personId)
            ?.display ?? null,
        worldRank: rank?.rank ?? null,
        recent: {
          played: recent.length,
          won: recent.filter((row) => row.won).length,
          lastPlayedAt: recent[0]?.completedAt?.toISOString() ?? null,
        },
        claimPending: candidate.claimPending,
        strength:
          candidate.score >= 90 ? ("strong" as const) : ("possible" as const),
      };
    }),
  };
}

/**
 * "That's me" on a suggested pro profile. Fills in the legal name (and the
 * date of birth, once) the claim review checks, then starts the existing
 * reviewed claim. It never links the profile: a Super Admin decides.
 */
export async function claimProProfile(input: {
  readonly actor: ApiActor;
  readonly targetHandle: string;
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
    targetHandle: input.targetHandle,
    idempotencyKey: input.idempotencyKey,
    requestId: input.requestId,
    ipAddress: input.ipAddress,
    now: input.now,
  });
}

/**
 * The competition background and Instagram a public profile shows: only
 * for an active adult whose profile is public. A public, latency-tolerant
 * read, so it goes to the read-only replica.
 */
export async function loadPublicCompetition(handle: string) {
  const person = await getReadOnlyDatabase().query.people.findFirst({
    where: and(
      eq(people.handle, handle),
      eq(people.status, "active"),
      eq(people.isMinor, false),
      eq(people.profileVisibility, "public"),
    ),
  });
  if (!person) return null;
  const level = levelOf(person.playingExperience);
  return {
    level,
    yearsPlaying: person.yearsPlaying,
    collegeName: person.collegeName,
    proTours: normalizeProTourSelections(person.proTours ?? []).flatMap(
      ({ tourId }) => {
        const tour = proTourById(tourId);
        return tour
          ? [{ id: tour.id, name: tour.name, shortName: tour.shortName }]
          : [];
      },
    ),
    instagramHandle: person.instagramHandle,
  };
}
