/**
 * The player's side: their page, who sees it, their colleges, and who is
 * interested. A verified guardian does all of it for a junior.
 */
import {
  type PlayerCollegeStage,
  type RecruitingPosition,
  type RecruitingProgram,
  recruitingStatus,
} from "@duna/core";
import {
  auditLog,
  getDatabase,
  getTransactionalDatabase,
  organizationParticipants,
  organizations,
  people,
  playerAthletics,
  recruitingProfileColleges,
  recruitingProfiles,
} from "@duna/db";
import { and, asc, eq, notInArray, sql } from "drizzle-orm";
import type { ApiActor } from "../../context";
import type {
  RecruitingMine,
  RecruitingMyCollege,
  RecruitingProfileFields,
  RecruitingSharing,
  RecruitingVideo,
} from "../../contracts/recruiting";
import { publicTenantCondition } from "../../demo-workspaces";
import {
  badRequest,
  conflict,
  forbidden,
  type Transaction,
} from "../training-programs/shared";
import {
  followedPeople,
  loadPersonFacts,
  staffPersonRef,
} from "../training-teams/shared";
import { ensureUniversity, loadCollege, loadColleges } from "./colleges";
import {
  contactForm,
  familyContacts,
  reachesColleges,
  saveFamilyContacts,
} from "./contacts";
import { requireOwnFilms, videosFor } from "./films";
import { loadRulebooks, rulebookFor } from "./rulebooks";
import {
  type ActingPlayer,
  actingPlayer,
  commitmentOf,
  currentTeams,
  interestIn,
  loadAthletics,
  type ProfileRow,
} from "./shared";

export interface PlayerContext {
  readonly actor: ApiActor;
  readonly requestId: string;
  readonly now: Date;
}

const blank = {
  status: "draft",
  programs: [] as string[],
  positions: [] as string[],
  homeCountry: null,
  homeState: null,
  gpa: null,
  standingReachMm: null,
  attackTouchMm: null,
  blockTouchMm: null,
  academicInterests: null,
  about: null,
  films: [],
  sharesSchedule: true,
  sharesWithClub: true,
  listedPublicly: false,
  clubOrganizationId: null,
  contactRoute: "club",
} satisfies Partial<ProfileRow>;

/** The clubs a player may send colleges to: their team's, or one they joined. */
async function clubsOf(personId: string, now: Date) {
  const [teams, joined] = await Promise.all([
    currentTeams([personId], now),
    getDatabase()
      .select({ id: organizations.id, name: organizations.name })
      .from(organizationParticipants)
      .innerJoin(
        organizations,
        eq(organizations.id, organizationParticipants.organizationId),
      )
      .where(
        and(
          eq(organizationParticipants.personId, personId),
          eq(organizationParticipants.status, "active"),
          publicTenantCondition(),
        ),
      )
      .orderBy(asc(organizations.name))
      .limit(20),
  ]);
  const clubs = new Map(
    teams.map((team) => [team.organizationId, team.clubName]),
  );
  for (const club of joined) {
    if (!clubs.has(club.id)) clubs.set(club.id, club.name);
  }
  return [...clubs].map(([id, name]) => ({ id, name }));
}

function missingFor(
  acting: ActingPlayer,
  profile: Pick<ProfileRow, "programs" | "positions">,
  gradYear: number | null | undefined,
): string[] {
  return [
    ...(gradYear ? [] : ["The year you finish high school"]),
    ...(profile.programs.length ? [] : ["What you play"]),
    ...(profile.positions.length ? [] : ["At least one position"]),
    ...(acting.person.birthDate ? [] : ["A birth date in your Duna profile"]),
  ];
}

export async function mine(
  context: PlayerContext,
  personId?: string,
): Promise<RecruitingMine> {
  const acting = await actingPlayer(context.actor, personId, context.now);
  const id = acting.personId;
  const followed = await followedPeople(context.actor);
  const [facts, [row], athletics, clubs, listed, interest, books, family] =
    await Promise.all([
      loadPersonFacts(followed),
      getDatabase()
        .select()
        .from(recruitingProfiles)
        .where(eq(recruitingProfiles.personId, id)),
      loadAthletics([id]),
      clubsOf(id, context.now),
      getDatabase()
        .select()
        .from(recruitingProfileColleges)
        .where(eq(recruitingProfileColleges.personId, id))
        .orderBy(asc(recruitingProfileColleges.rank)),
      interestIn([id], context.now),
      loadRulebooks(),
      familyContacts([id]),
    ]);
  const profile = row ?? blank;
  const own = athletics.get(id);
  const gradYear = own?.hsGraduationYear ?? undefined;
  const programs = profile.programs as RecruitingProgram[];
  const colleges = await loadColleges(listed.map((item) => item.universityId));
  const summary = interest.get(id)!;
  const marked = new Map(
    summary.named.map((item) => [item.college.id, item.interest]),
  );
  const commitment = commitmentOf(own);
  const person = (value: string) => ({
    ...staffPersonRef(facts.get(value), value),
    isJunior: facts.get(value)?.isMinor ?? false,
  });
  return {
    people: followed.map(person),
    person: person(id),
    status: profile.status as RecruitingMine["status"],
    fields: {
      gradYear: gradYear ?? null,
      programs,
      positions: profile.positions as RecruitingPosition[],
      country: profile.homeCountry ?? "",
      state: profile.homeState ?? "",
      highSchool: own?.highSchoolName ?? "",
      gpa: profile.gpa === null ? null : Number(profile.gpa),
      heightMm: acting.person.heightMillimeters,
      standingReachMm: profile.standingReachMm,
      attackTouchMm: profile.attackTouchMm,
      blockTouchMm: profile.blockTouchMm,
      academicInterests: profile.academicInterests ?? "",
      about: profile.about ?? "",
      films: [...profile.films],
      commitment: commitment?.collegeId
        ? { status: commitment.status, collegeId: commitment.collegeId }
        : null,
    },
    ...(commitment ? { commitment } : {}),
    sharing: {
      sharesSchedule: profile.sharesSchedule,
      sharesWithClub: profile.sharesWithClub,
      listedPublicly: profile.listedPublicly,
      // Their team's club until they say otherwise.
      clubOrganizationId:
        profile.clubOrganizationId ?? (row ? null : (clubs[0]?.id ?? null)),
      contactRoute: profile.contactRoute as RecruitingSharing["contactRoute"],
      parent: contactForm(family, "parent"),
      player: contactForm(family, "player"),
    },
    canAllow: acting.canAllow,
    missing: missingFor(acting, profile, gradYear),
    tooYoung: acting.tooYoung,
    clubs,
    colleges: listed.flatMap((item): RecruitingMyCollege[] => {
      const college = colleges.get(item.universityId);
      if (!college) return [];
      const program =
        programs.find((value) =>
          college.programs.some((offered) => offered.program === value),
        ) ?? programs[0];
      const messages = recruitingStatus({
        rulebook: program
          ? rulebookFor(books, college, program, context.now)
          : undefined,
        gradYear,
        on: context.now,
      }).find((status) => status.action === "messages")!;
      const mark = marked.get(college.id);
      return [
        {
          college,
          rank: item.rank,
          stage: item.stage as PlayerCollegeStage,
          note: item.note ?? "",
          visibleToCollege: item.visibleToCollege,
          ...(program ? { program } : {}),
          messages: messages.state,
          ...(messages.opensOn ? { messagesOpenOn: messages.opensOn } : {}),
          ...(mark ? { interest: mark } : {}),
        },
      ];
    }),
    interest: summary,
  };
}

async function writer(context: PlayerContext, personId: string | undefined) {
  const acting = await actingPlayer(context.actor, personId, context.now);
  if (acting.tooYoung) {
    forbidden("A recruiting page is for players who are 13 or older.");
  }
  return acting;
}

function record(
  transaction: Transaction,
  context: PlayerContext,
  personId: string,
  action: string,
  reason: string,
) {
  return transaction.insert(auditLog).values({
    actorPersonId: context.actor.personId,
    actorType: "person",
    action,
    entityType: "recruiting-profile",
    entityId: personId,
    reason,
    traceId: context.requestId,
    createdAt: context.now,
  });
}

export async function saveProfile(
  context: PlayerContext,
  input: {
    readonly personId?: string;
    readonly fields: RecruitingProfileFields;
  },
): Promise<RecruitingMine> {
  const acting = await writer(context, input.personId);
  const { fields } = input;
  await requireOwnFilms(acting.personId, fields.films);
  const college = fields.commitment
    ? await loadCollege(fields.commitment.collegeId)
    : undefined;
  await getTransactionalDatabase().transaction(async (transaction) => {
    const values = {
      programs: [...new Set(fields.programs)],
      positions: [...new Set(fields.positions)],
      homeCountry: fields.country || null,
      homeState: fields.state || null,
      gpa: fields.gpa === null ? null : fields.gpa.toFixed(2),
      standingReachMm: fields.standingReachMm,
      attackTouchMm: fields.attackTouchMm,
      blockTouchMm: fields.blockTouchMm,
      academicInterests: fields.academicInterests || null,
      about: fields.about || null,
      films: fields.films,
      updatedAt: context.now,
    };
    const [current] = await transaction
      .select({ status: recruitingProfiles.status })
      .from(recruitingProfiles)
      .where(eq(recruitingProfiles.personId, acting.personId))
      .for("update");
    if (
      current?.status === "live" &&
      (!fields.programs.length || !fields.positions.length || !fields.gradYear)
    ) {
      badRequest(
        "Colleges can see this page. Keep a graduation year, what you play and a position, or pause it first.",
      );
    }
    await transaction
      .insert(recruitingProfiles)
      .values({ personId: acting.personId, ...values })
      .onConflictDoUpdate({ target: recruitingProfiles.personId, set: values });
    await transaction
      .update(people)
      .set({ heightMillimeters: fields.heightMm, updatedAt: context.now })
      .where(eq(people.id, acting.personId));
    const [before] = await transaction
      .select()
      .from(playerAthletics)
      .where(eq(playerAthletics.personId, acting.personId))
      .for("update");
    // A college only the club typed has no catalog id and is not on the form:
    // saving the rest of the page must not wipe it.
    const typedByClub =
      !fields.commitment &&
      Boolean(before?.committedCollegeName) &&
      !before?.committedCollegeId;
    const commitment = typedByClub
      ? {}
      : {
          commitmentStatus: fields.commitment
            ? fields.commitment.status
            : before?.commitmentStatus
              ? "uncommitted"
              : null,
          committedCollegeName: college?.name.slice(0, 160) ?? null,
          committedCollegeId: college?.id ?? null,
          committedOn:
            college && before?.committedCollegeId === college.id
              ? before.committedOn
              : null,
        };
    const athletics = {
      hsGraduationYear: fields.gradYear,
      highSchoolName: fields.highSchool || null,
      ...commitment,
      source: acting.asGuardian ? "guardian" : "player",
      sourceOrganizationId: null,
      updatedByPersonId: context.actor.personId,
      updatedAt: context.now,
    };
    await transaction
      .insert(playerAthletics)
      .values({ personId: acting.personId, ...athletics })
      .onConflictDoUpdate({ target: playerAthletics.personId, set: athletics });
    await record(
      transaction,
      context,
      acting.personId,
      "recruiting.profile.saved",
      "Saved the recruiting page.",
    );
  });
  return mine(context, acting.personId);
}

function requireAllowed(acting: ActingPlayer): void {
  if (acting.canAllow) return;
  forbidden(
    acting.person.birthDate
      ? "A parent or guardian confirmed on Duna decides who sees a junior's recruiting page."
      : "Add your birth date to your Duna profile first.",
  );
}

export async function saveSharing(
  context: PlayerContext,
  input: { readonly personId?: string; readonly sharing: RecruitingSharing },
): Promise<RecruitingMine> {
  const acting = await writer(context, input.personId);
  requireAllowed(acting);
  const { sharing } = input;
  if (
    sharing.contactRoute !== "club" &&
    !reachesColleges(sharing[sharing.contactRoute])
  ) {
    badRequest(
      `Add ${sharing.contactRoute === "parent" ? "a parent's" : "the player's"} email or mobile number and let colleges see it.`,
    );
  }
  if (sharing.clubOrganizationId) {
    const clubs = await clubsOf(acting.personId, context.now);
    if (!clubs.some((club) => club.id === sharing.clubOrganizationId)) {
      badRequest("Choose one of the player's own clubs.");
    }
  }
  const values = {
    sharesSchedule: sharing.sharesSchedule,
    sharesWithClub: sharing.sharesWithClub,
    listedPublicly: sharing.listedPublicly,
    clubOrganizationId: sharing.clubOrganizationId,
    contactRoute: sharing.contactRoute,
    updatedAt: context.now,
  };
  await getTransactionalDatabase().transaction(async (transaction) => {
    await transaction
      .insert(recruitingProfiles)
      .values({ personId: acting.personId, ...values })
      .onConflictDoUpdate({ target: recruitingProfiles.personId, set: values });
    await saveFamilyContacts(
      transaction,
      acting.personId,
      sharing,
      context.now,
    );
    const shown = (["parent", "player"] as const).flatMap((whose) =>
      (
        [
          "emailToColleges",
          "emailToClub",
          "phoneToColleges",
          "phoneToClub",
        ] as const
      )
        .filter((part) => sharing[whose][part])
        .map((part) => `${whose} ${part}`),
    );
    await record(
      transaction,
      context,
      acting.personId,
      "recruiting.sharing.saved",
      // Who sees what, never the address or number itself.
      `Shares: schedule ${sharing.sharesSchedule}, club ${sharing.sharesWithClub}, open listing ${sharing.listedPublicly}, contact ${sharing.contactRoute}, ${shown.join(", ") || "no family contact"}.`,
    );
  });
  return mine(context, acting.personId);
}

/** Up or down. Up needs the adult's or guardian's yes; anyone may pause. */
export async function setStatus(
  context: PlayerContext,
  input: { readonly personId?: string; readonly status: "live" | "paused" },
): Promise<RecruitingMine> {
  const acting = await writer(context, input.personId);
  if (input.status === "live") requireAllowed(acting);
  await getTransactionalDatabase().transaction(async (transaction) => {
    const [row] = await transaction
      .select()
      .from(recruitingProfiles)
      .where(eq(recruitingProfiles.personId, acting.personId))
      .for("update");
    if (!row) conflict("Fill in the recruiting page first.");
    if (input.status === "live") {
      const [own] = await transaction
        .select({ gradYear: playerAthletics.hsGraduationYear })
        .from(playerAthletics)
        .where(eq(playerAthletics.personId, acting.personId));
      const missing = missingFor(acting, row, own?.gradYear);
      if (missing.length) badRequest(`Still needed: ${missing.join(", ")}.`);
    }
    await transaction
      .update(recruitingProfiles)
      .set({
        status: input.status,
        ...(input.status === "live"
          ? {
              allowedByPersonId: context.actor.personId,
              allowedAt: context.now,
            }
          : { listedPublicly: false }),
        updatedAt: context.now,
      })
      .where(eq(recruitingProfiles.personId, acting.personId));
    await record(
      transaction,
      context,
      acting.personId,
      `recruiting.profile.${input.status}`,
      input.status === "live"
        ? "Allowed confirmed colleges to see the recruiting page."
        : "Took the recruiting page down.",
    );
  });
  return mine(context, acting.personId);
}

export async function saveColleges(
  context: PlayerContext,
  input: {
    readonly personId?: string;
    readonly colleges: readonly {
      readonly universityId: string;
      readonly stage: PlayerCollegeStage;
      readonly note: string;
      readonly visibleToCollege: boolean;
    }[];
  },
): Promise<RecruitingMine> {
  const acting = await writer(context, input.personId);
  const personId = acting.personId;
  await getTransactionalDatabase().transaction(async (transaction) => {
    // Two devices saving at once: the whole list is one thing.
    await transaction.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`recruiting-colleges:${personId}`}, 0))`,
    );
    for (const { universityId } of input.colleges) {
      await ensureUniversity(transaction, universityId);
    }
    const kept = input.colleges.map((item) => item.universityId);
    await transaction
      .delete(recruitingProfileColleges)
      .where(
        and(
          eq(recruitingProfileColleges.personId, personId),
          kept.length
            ? notInArray(recruitingProfileColleges.universityId, kept)
            : undefined,
        ),
      );
    for (const [index, item] of input.colleges.entries()) {
      const values = {
        rank: index + 1,
        stage: item.stage,
        note: item.note || null,
        visibleToCollege: item.visibleToCollege,
        updatedAt: context.now,
      };
      await transaction
        .insert(recruitingProfileColleges)
        .values({ personId, universityId: item.universityId, ...values })
        .onConflictDoUpdate({
          target: [
            recruitingProfileColleges.personId,
            recruitingProfileColleges.universityId,
          ],
          set: values,
        });
    }
  });
  return mine(context, personId);
}

/** The player's own Film section, to pick from. */
export async function videos(
  context: PlayerContext,
  personId?: string,
): Promise<{ videos: RecruitingVideo[] }> {
  const acting = await actingPlayer(context.actor, personId, context.now);
  return { videos: await videosFor(context.actor, acting.personId) };
}
