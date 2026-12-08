/**
 * Duna Rating onboarding: the few answers that set a new player's starting
 * Duna Rating (level, years, college or pro tours, Instagram), saved to the
 * player profile, then a `rating.profile-prior` workflow job for the rating
 * engine. Imported playing history the player may own ("Is this your
 * playing history?") lives in ./playing-history; choosing it only starts
 * the reviewed profile claim. Nothing here links a profile by itself.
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
  getDatabase,
  getReadOnlyDatabase,
  guardianships,
  people,
  workflowJobs,
} from "@duna/db";
import { and, eq, inArray } from "drizzle-orm";
import { stableHash } from "../../canonical";
import type { ApiActor } from "../../context";
import { recordOwnBirthDate } from "../../identity";
import { assertProfileSubjectAuthority } from "../../profile-onboarding";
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
    birthDate: person.birthDate,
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
 * "About you": the player's own legal name and, once, their date of birth.
 * The date of birth goes through `recordOwnBirthDate`, which recomputes
 * `is_minor` and `age_band` and locks it.
 */
export async function saveOwnIdentity(input: {
  readonly actor: ApiActor;
  readonly legalGivenName: string;
  readonly legalFamilyName: string;
  readonly birthDate?: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}) {
  const subject = await assertProfileSubjectAuthority({ actor: input.actor });
  const given = input.legalGivenName.trim();
  const family = input.legalFamilyName.trim();
  if (given !== subject.legalGivenName || family !== subject.legalFamilyName) {
    await getDatabase()
      .update(people)
      .set({
        legalGivenName: given,
        legalFamilyName: family,
        updatedAt: input.now,
      })
      .where(eq(people.id, subject.id));
  }
  if (!input.birthDate && !subject.birthDate) {
    throw new RatingOnboardingError(
      "BAD_REQUEST",
      "Add your date of birth. It keeps matches age-appropriate and juniors safe.",
    );
  }
  const age =
    input.birthDate && input.birthDate !== subject.birthDate
      ? await recordOwnBirthDate({
          actor: input.actor,
          birthDate: input.birthDate,
          requestId: input.requestId,
          ipAddress: input.ipAddress,
          now: input.now,
        })
      : { isMinor: subject.isMinor, ageBand: subject.ageBand };
  return {
    personId: subject.id,
    isMinor: age.isMinor,
    ageBand: age.ageBand,
    birthDate: input.birthDate ?? subject.birthDate,
  };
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
