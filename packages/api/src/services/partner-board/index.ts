/**
 * The Duna-wide partner board for tournament divisions.
 *
 * A player says "I want to play this division and need a partner". Anyone on
 * Duna can find the post (not only the club's members) and team up, the way
 * they join an open match:
 *
 * - A post from a player who already registered (their team is waiting for
 *   a teammate) is joined directly: the joiner takes the open place on that
 *   team entry through the same claim a captain's invitation uses, so the
 *   division's age, gender, rating and members-only rules are checked by
 *   `claimTeamEntry`. They then pay their own spot if the captain did not
 *   pay for the whole team.
 * - A post from a free agent (not registered yet) is answered by
 *   registering with them as the teammate, or, if the joiner already has a
 *   team in that division with a place free, by inviting them to it. The
 *   free agent accepts that invitation as usual.
 * - The poster may set a Duna Rating range for their partner. A player
 *   outside it asks to team up instead, as with an open match, and the
 *   poster decides.
 * - Juniors post and team up through a verified guardian, who acts for them
 *   (`assertSubjectAuthority`); they are shown by first name and last
 *   initial, without a photo. A junior's post pairs with juniors: an adult
 *   (only where the division admits both) asks, and a verified guardian of
 *   the junior approves before they can team up. A guardian teaming their
 *   junior up with an adult's post is that approval.
 * - Posts end when the poster closes them, when registration closes, or
 *   when the team has no open place left.
 * - Showcase demo clubs' posts appear on that event's own board only, never
 *   on the Duna-wide board.
 */
import {
  auditLog,
  divisions,
  eventBlueprints,
  eventPartnerPosts,
  eventPartnerRequests,
  getDatabase,
  guardianships,
  messages,
  people,
  ratings,
  registrations,
  sessions,
  teamEntries,
} from "@duna/db";
import { evaluateDivisionCriteria, juniorDisplayName } from "@duna/core";
import { and, eq, inArray, lte, or, sql } from "drizzle-orm";
import {
  CheckoutError,
  claimTeamEntry,
  updateTeamEntryRoster,
  type TeamClaimSummary,
} from "../../checkout";
import {
  assertSubjectAuthority,
  evaluateRegistrationForSession,
} from "../../commerce";
import type { ApiActor } from "../../context";
import { sessionNotInDemoClub } from "../../demo-workspaces";
import { canonicalPublicWebUrl } from "../../public-web-url";
import { sendTransactionalEmail } from "../../resend";
import { ownRegistration } from "../club-entries/entered-by-club";

export const PARTNER_POST_NOTE_MAX = 140;
const ACTIVE_REGISTRATION = [
  "pending",
  "confirmed",
  "waitlisted",
  "checked-in",
] as const;
const OPEN_SESSION = ["published", "registration-open"] as const;

type Roster = (typeof teamEntries.$inferSelect)["roster"];

export interface PartnerPostView {
  readonly id: string;
  readonly kind: "team" | "player";
  readonly own: boolean;
  readonly event: {
    readonly sessionId: string;
    readonly title: string;
    readonly slug: string;
    readonly startsAt: string;
    readonly timezone: string;
    readonly venueName?: string;
    readonly place?: string;
  };
  readonly division: {
    readonly id: string;
    readonly name: string;
    readonly teamSize: number;
    readonly gender?: string;
    readonly ageMinimum?: number;
    readonly ageMaximum?: number;
    readonly ratingMinimum?: number;
    readonly ratingMaximum?: number;
  };
  readonly poster: {
    readonly id: string;
    /** A junior is shown by first name and last initial, with no photo. */
    readonly junior: boolean;
    readonly displayName: string;
    readonly handle?: string;
    readonly avatarUrl?: string;
    readonly homeMarket?: string;
    readonly rating?: number;
  };
  /** Places still open on the poster's team (a free agent needs one partner). */
  readonly openPlaces: number;
  readonly ratingMinimum?: number;
  readonly ratingMaximum?: number;
  readonly note?: string;
  readonly expiresAt: string;
  /** Whether the person looking fits the division's rules and the poster's range. */
  readonly fit: PartnerFit;
  /** The looking player's request to team up with this post, if any. */
  readonly request?: {
    readonly id: string;
    readonly status: PartnerRequestStatus;
  };
}

export type PartnerRequestNeed = "rating" | "guardian";
export type PartnerRequestStatus =
  "pending" | "approved" | "declined" | "withdrawn" | "expired";

export interface PartnerFit {
  /** May team up directly. */
  readonly eligible: boolean;
  /** May ask the poster (or the junior's guardian) instead. */
  readonly canRequest: boolean;
  /** Why a request is needed. */
  readonly needs: readonly PartnerRequestNeed[];
  readonly reasons: readonly string[];
}

export interface PartnerRequestView {
  readonly id: string;
  readonly postId: string;
  readonly status: PartnerRequestStatus;
  readonly needs: readonly PartnerRequestNeed[];
  readonly note?: string;
  readonly createdAt: string;
  readonly event: { readonly title: string; readonly slug: string };
  readonly division: { readonly id: string; readonly name: string };
  /** The player who would team up. */
  readonly player: {
    readonly id: string;
    readonly junior: boolean;
    readonly displayName: string;
    readonly rating?: number;
  };
  /** The post's player. */
  readonly poster: {
    readonly id: string;
    readonly junior: boolean;
    readonly displayName: string;
  };
  /** The signed-in person may approve or decline it. */
  readonly canDecide: boolean;
}

export interface PartnerJunior {
  readonly id: string;
  readonly displayName: string;
}

export type PartnerPostJoinResult =
  | {
      readonly next: "pay-or-done";
      readonly claimToken: string;
      readonly paymentRequired: boolean;
      readonly teamComplete: boolean;
    }
  | {
      readonly next: "register";
      readonly eventSlug: string;
      readonly divisionId: string;
      readonly postId: string;
    }
  | { readonly next: "invited"; readonly claimToken: string };

function boardError(
  message: string,
  code: CheckoutError["code"] = "CHECKOUT_UNAVAILABLE",
): never {
  throw new CheckoutError(code, message);
}

function requireDatabase() {
  if (!process.env.DATABASE_URL) {
    boardError(
      "The partner board needs the connected Duna database.",
      "DATABASE_REQUIRED",
    );
  }
  return getDatabase();
}

/** When registration closes: the configured close, else the start. */
export function partnerPostDeadline(input: {
  readonly registrationSettings?: unknown;
  readonly startsAt: Date;
}): Date {
  const settings = (input.registrationSettings ?? {}) as Record<
    string,
    unknown
  >;
  const configured =
    settings.registrationClosesAt ??
    settings.registrationCloseAt ??
    settings.closesAt;
  if (typeof configured === "string" && !Number.isNaN(Date.parse(configured))) {
    const close = new Date(configured);
    return close < input.startsAt ? close : input.startsAt;
  }
  return input.startsAt;
}

export function formatRange(minimum?: number | null, maximum?: number | null) {
  if (minimum != null && maximum != null)
    return `${minimum.toFixed(1)} to ${maximum.toFixed(1)}`;
  if (minimum != null) return `${minimum.toFixed(1)} or higher`;
  if (maximum != null) return `${maximum.toFixed(1)} or lower`;
  return "";
}

type DivisionSettings = {
  readonly ratingMinimum?: number;
  readonly ratingMaximum?: number;
  readonly ageMinimum?: number;
  readonly ageMaximum?: number;
  readonly gender?: string;
};

/**
 * The division's own rules, then the poster's Duna Rating range and the
 * junior pairing rule. A division rule a player fails cannot be asked
 * around; a rating outside the range, or an adult teaming up with a junior,
 * can be asked for (`canRequest`). An approved request clears both.
 */
export function partnerFit(input: {
  readonly division: DivisionSettings;
  readonly postMinimum?: number | null;
  readonly postMaximum?: number | null;
  readonly posterIsMinor?: boolean;
  readonly person: {
    readonly rating: number;
    readonly birthDate?: string | null;
    readonly genderCategory?: string | null;
    readonly isMinor: boolean;
  };
  readonly approved?: boolean;
  readonly asOf: Date;
}): PartnerFit {
  const division = evaluateDivisionCriteria({
    criteria: input.division,
    participant: input.person,
    asOf: input.asOf,
  });
  if (division.reasons.length) {
    return {
      eligible: false,
      canRequest: false,
      needs: [],
      reasons: [...division.reasons],
    };
  }
  const needs: PartnerRequestNeed[] = [];
  const reasons: string[] = [];
  const outside =
    (input.postMinimum != null && input.person.rating < input.postMinimum) ||
    (input.postMaximum != null && input.person.rating > input.postMaximum);
  if (outside) {
    needs.push("rating");
    reasons.push(
      `Looking for a partner rated ${formatRange(input.postMinimum, input.postMaximum)}`,
    );
  }
  if (input.posterIsMinor && !input.person.isMinor) {
    needs.push("guardian");
    reasons.push("A junior's parent or guardian approves an adult partner");
  }
  if (input.approved || needs.length === 0) {
    return { eligible: true, canRequest: false, needs: [], reasons: [] };
  }
  return { eligible: false, canRequest: true, needs, reasons };
}

async function loadDivisionContext(divisionId: string) {
  const database = requireDatabase();
  const row = (
    await database
      .select({
        divisionId: divisions.id,
        divisionName: divisions.name,
        discipline: divisions.discipline,
        teamSize: divisions.teamSize,
        settings: divisions.settings,
        sessionId: sessions.id,
        sessionStatus: sessions.status,
        title: sessions.title,
        slug: sessions.slug,
        startsAt: sessions.startsAt,
        registrationSettings: eventBlueprints.registrationSettings,
      })
      .from(divisions)
      .innerJoin(sessions, eq(divisions.sessionId, sessions.id))
      .leftJoin(eventBlueprints, eq(eventBlueprints.sessionId, sessions.id))
      .where(eq(divisions.id, divisionId))
      .limit(1)
  )[0];
  if (!row) boardError("This division was not found.", "EVENT_NOT_FOUND");
  return {
    ...row,
    deadline: partnerPostDeadline({
      registrationSettings: row.registrationSettings,
      startsAt: row.startsAt,
    }),
  };
}

async function personWithRating(personId: string, discipline: string) {
  const database = requireDatabase();
  const person = await database.query.people.findFirst({
    where: eq(people.id, personId),
  });
  if (!person)
    boardError("Your Duna player profile was not found.", "EVENT_NOT_FOUND");
  const rating = await database.query.ratings.findFirst({
    where: and(
      eq(ratings.personId, personId),
      eq(
        ratings.discipline,
        discipline as typeof ratings.$inferSelect.discipline,
      ),
    ),
  });
  return { person, rating: rating?.display ?? 1 };
}

/** The team entry this person captains in a division, if any is active. */
async function captainEntry(personId: string, divisionId: string) {
  const database = requireDatabase();
  return (
    await database
      .select({
        id: teamEntries.id,
        status: teamEntries.status,
        roster: teamEntries.roster,
        expectedTeamSize: teamEntries.expectedTeamSize,
        claimToken: teamEntries.claimToken,
      })
      .from(teamEntries)
      .innerJoin(
        registrations,
        eq(teamEntries.registrationId, registrations.id),
      )
      .where(
        and(
          eq(registrations.personId, personId),
          ownRegistration(),
          eq(registrations.divisionId, divisionId),
          inArray(registrations.status, [...ACTIVE_REGISTRATION]),
          inArray(teamEntries.status, ["assembling", "ready", "confirmed"]),
        ),
      )
      .limit(1)
  )[0];
}

/** Whether this person has already taken a place on someone's team here. */
async function claimedElsewhere(personId: string, divisionId: string) {
  const rows = await requireDatabase().execute(sql`
    SELECT 1 FROM team_entries entry
    JOIN registrations registration ON registration.id = entry.registration_id
    WHERE registration.division_id = ${divisionId}::uuid
      AND registration.status IN ('pending', 'confirmed', 'waitlisted', 'checked-in')
      AND entry.status IN ('assembling', 'ready', 'confirmed')
      AND entry.roster @> jsonb_build_array(jsonb_build_object('personId', ${personId}::text, 'status', 'claimed'))
    LIMIT 1
  `);
  return rows.rows.length > 0;
}

/**
 * Whether this person is on a live team in this division in any role: as
 * captain of their own entry, or holding a place on someone else's. Taking
 * a place on a team needs this; inviting a free agent to your own team
 * needs only {@link claimedElsewhere}.
 */
async function onTeamInDivision(personId: string, divisionId: string) {
  return (
    Boolean(await captainEntry(personId, divisionId)) ||
    (await claimedElsewhere(personId, divisionId))
  );
}

export function openPlaces(entry: {
  readonly expectedTeamSize: number;
  readonly roster: Roster;
}): number {
  const claimed = entry.roster.filter(
    (member) => member.status === "claimed",
  ).length;
  return Math.max(0, entry.expectedTeamSize - 1 - claimed);
}

/**
 * The player an action is for: the signed-in adult, or a junior they are a
 * verified guardian of. A junior's own account cannot post or team up.
 */
async function actingFor(actor: ApiActor, subjectPersonId?: string) {
  const { person } = await assertSubjectAuthority({
    actor,
    subjectPersonId: subjectPersonId ?? actor.personId,
  });
  return person;
}

async function verifiedGuardianIds(minorId: string) {
  const rows = await getDatabase()
    .select({ guardianId: guardianships.guardianId })
    .from(guardianships)
    .where(
      and(eq(guardianships.minorId, minorId), eq(guardianships.verified, true)),
    );
  return rows.map((row) => row.guardianId);
}

/** The juniors this person is a verified guardian of. */
export async function partnerJuniors(
  actor: ApiActor,
): Promise<readonly PartnerJunior[]> {
  if (!process.env.DATABASE_URL) return [];
  const rows = await getDatabase()
    .select({ id: people.id, displayName: people.displayName })
    .from(guardianships)
    .innerJoin(people, eq(people.id, guardianships.minorId))
    .where(
      and(
        eq(guardianships.guardianId, actor.personId),
        eq(guardianships.verified, true),
        eq(people.isMinor, true),
      ),
    );
  return rows;
}

/** Who decides a request: the poster, or a junior poster's guardians. */
async function requestDeciders(post: { readonly personId: string }) {
  const poster = await getDatabase().query.people.findFirst({
    where: eq(people.id, post.personId),
  });
  if (!poster) return [];
  return poster.isMinor ? await verifiedGuardianIds(poster.id) : [poster.id];
}

const shownName = (person: {
  readonly displayName: string;
  readonly isMinor: boolean;
}) =>
  person.isMinor ? juniorDisplayName(person.displayName) : person.displayName;

function validateRange(minimum?: number, maximum?: number) {
  for (const value of [minimum, maximum]) {
    if (
      value !== undefined &&
      (!Number.isFinite(value) || value < 0 || value > 10)
    ) {
      boardError(
        "A Duna Rating range runs from 0 to 10.",
        "EVENT_NOT_CHECKOUT_ELIGIBLE",
      );
    }
  }
  if (minimum !== undefined && maximum !== undefined && minimum > maximum) {
    boardError(
      "The lowest Duna Rating must not be above the highest.",
      "EVENT_NOT_CHECKOUT_ELIGIBLE",
    );
  }
}

/**
 * Post (or update) "looking for a partner" in a division. A registered
 * captain's post is attached to their team; anyone else posts as a free
 * agent after the division's rules are checked for them.
 */
export async function postForPartner(input: {
  readonly actor: ApiActor;
  readonly divisionId: string;
  /** A junior the signed-in guardian posts for. */
  readonly subjectPersonId?: string;
  readonly ratingMinimum?: number;
  readonly ratingMaximum?: number;
  readonly note?: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<{ readonly id: string; readonly kind: "team" | "player" }> {
  const database = requireDatabase();
  validateRange(input.ratingMinimum, input.ratingMaximum);
  const context = await loadDivisionContext(input.divisionId);
  if (
    !(OPEN_SESSION as readonly string[]).includes(context.sessionStatus) ||
    context.startsAt <= input.now ||
    context.deadline <= input.now
  ) {
    boardError(
      "Registration for this event has closed, so the partner board is closed too.",
    );
  }
  if ((context.teamSize ?? 2) < 2) {
    boardError(
      "This division is for individual players, so there is no partner to find.",
    );
  }
  const person = await actingFor(input.actor, input.subjectPersonId);
  const playerId = person.id;
  const entry = await captainEntry(playerId, input.divisionId);
  let teamEntryId: string | null = null;
  if (entry) {
    if (entry.status !== "assembling" || openPlaces(entry) === 0) {
      boardError("Your team in this division is already complete.");
    }
    teamEntryId = entry.id;
  } else {
    if (await claimedElsewhere(playerId, input.divisionId)) {
      boardError("You're already on a team in this division.");
    }
    // A free agent must be able to enter: the same rules as a teammate.
    await evaluateRegistrationForSession({
      actor: input.actor,
      sessionId: context.sessionId,
      divisionId: input.divisionId,
      subjectPersonId: playerId,
      inviteCodes: [],
      entryRole: "teammate",
      now: input.now,
    });
  }
  const note = input.note?.trim().slice(0, PARTNER_POST_NOTE_MAX) || null;
  const values = {
    teamEntryId,
    ratingMinimum: input.ratingMinimum ?? null,
    ratingMaximum: input.ratingMaximum ?? null,
    note,
    postedByPersonId: input.actor.personId,
    expiresAt: context.deadline,
    updatedAt: input.now,
  };
  const existing = await database.query.eventPartnerPosts.findFirst({
    where: and(
      eq(eventPartnerPosts.divisionId, input.divisionId),
      eq(eventPartnerPosts.personId, playerId),
      eq(eventPartnerPosts.status, "open"),
    ),
  });
  const id = existing
    ? (
        await database
          .update(eventPartnerPosts)
          .set(values)
          .where(eq(eventPartnerPosts.id, existing.id))
          .returning({ id: eventPartnerPosts.id })
      )[0]!.id
    : (
        await database
          .insert(eventPartnerPosts)
          .values({
            ...values,
            sessionId: context.sessionId,
            divisionId: input.divisionId,
            personId: playerId,
            status: "open",
            createdAt: input.now,
          })
          .returning({ id: eventPartnerPosts.id })
      )[0]!.id;
  await database.insert(auditLog).values({
    actorPersonId: input.actor.personId,
    actorType: "person",
    action: existing ? "partner-post.updated" : "partner-post.created",
    entityType: "partner-post",
    entityId: id,
    reason: `${
      teamEntryId
        ? "A registered player asked for a teammate on the partner board."
        : "A free agent asked for a partner on the partner board."
    }${playerId === input.actor.personId ? "" : " Posted by a verified guardian for a junior."}`,
    traceId: input.requestId,
    ipAddress: input.ipAddress,
    createdAt: input.now,
  });
  return { id, kind: teamEntryId ? "team" : "player" };
}

export async function closePartnerPost(input: {
  readonly actor: ApiActor;
  readonly postId: string;
  readonly requestId: string;
  readonly now: Date;
}): Promise<{ readonly closed: boolean }> {
  const database = requireDatabase();
  const post = await database.query.eventPartnerPosts.findFirst({
    where: eq(eventPartnerPosts.id, input.postId),
  });
  if (!post) return { closed: false };
  // The poster, or a verified guardian of a junior poster.
  await actingFor(input.actor, post.personId);
  const closed = await database
    .update(eventPartnerPosts)
    .set({ status: "closed", updatedAt: input.now })
    .where(
      and(
        eq(eventPartnerPosts.id, input.postId),
        eq(eventPartnerPosts.status, "open"),
      ),
    )
    .returning({ id: eventPartnerPosts.id });
  if (closed.length) {
    await database
      .update(eventPartnerRequests)
      .set({ status: "expired", updatedAt: input.now })
      .where(
        and(
          eq(eventPartnerRequests.postId, input.postId),
          eq(eventPartnerRequests.status, "pending"),
        ),
      );
  }
  if (closed.length) {
    await database.insert(auditLog).values({
      actorPersonId: input.actor.personId,
      actorType: "person",
      action: "partner-post.closed",
      entityType: "partner-post",
      entityId: input.postId,
      reason: "The player took their partner board post down.",
      traceId: input.requestId,
      createdAt: input.now,
    });
  }
  return { closed: closed.length > 0 };
}

type BoardRow = {
  id: string;
  person_id: string;
  team_entry_id: string | null;
  rating_minimum: number | null;
  rating_maximum: number | null;
  note: string | null;
  expires_at: Date | string;
  session_id: string;
  title: string;
  slug: string;
  starts_at: Date | string;
  timezone: string;
  venue_name: string | null;
  locality: string | null;
  administrative_area: string | null;
  division_id: string;
  division_name: string;
  discipline: string;
  team_size: number;
  settings: DivisionSettings | null;
  display_name: string;
  poster_is_minor: boolean;
  handle: string | null;
  avatar_url: string | null;
  home_market: string | null;
  rating: number | null;
  expected_team_size: number | null;
  roster: Roster | null;
};

const iso = (value: Date | string) => new Date(value).toISOString();

/**
 * Open posts, Duna-wide (or one event's), soonest event first. Each post says
 * whether the person looking fits it; joining checks again on the server.
 */
export async function searchPartnerPosts(input: {
  readonly actor: ApiActor;
  /** A junior the signed-in guardian is looking for a partner for. */
  readonly forPersonId?: string;
  readonly query?: string;
  readonly sessionId?: string;
  readonly divisionId?: string;
  readonly mine?: boolean;
  readonly fitsMe?: boolean;
  readonly limit: number;
  readonly now: Date;
}): Promise<readonly PartnerPostView[]> {
  if (!process.env.DATABASE_URL) return [];
  const database = getDatabase();
  const lookingId =
    input.forPersonId && input.forPersonId !== input.actor.personId
      ? (await actingFor(input.actor, input.forPersonId)).id
      : input.actor.personId;
  const juniors = input.mine === true ? await partnerJuniors(input.actor) : [];
  const mineIds = [input.actor.personId, ...juniors.map((junior) => junior.id)];
  const query = input.query?.trim().slice(0, 80) ?? "";
  const nowIso = input.now.toISOString();
  const rows = await database.execute(sql`
    SELECT
      post.id, post.person_id, post.team_entry_id, post.rating_minimum,
      post.rating_maximum, post.note, post.expires_at,
      session.id AS session_id, session.title, session.slug,
      session.starts_at, session.timezone,
      venue.name AS venue_name, venue.locality, venue.administrative_area,
      division.id AS division_id, division.name AS division_name,
      division.discipline, division.team_size, division.settings,
      poster.display_name, poster.is_minor AS poster_is_minor,
      poster.handle, poster.avatar_url, poster.home_market,
      rating.display AS rating,
      entry.expected_team_size, entry.roster
    FROM event_partner_posts post
    JOIN sessions session ON session.id = post.session_id
    JOIN divisions division ON division.id = post.division_id
    JOIN people poster ON poster.id = post.person_id
    LEFT JOIN venues venue ON venue.id = session.venue_id
    LEFT JOIN ratings rating
      ON rating.person_id = post.person_id AND rating.discipline = division.discipline
    LEFT JOIN team_entries entry ON entry.id = post.team_entry_id
    WHERE post.status = 'open'
      AND post.expires_at > ${nowIso}::timestamptz
      AND session.starts_at > ${nowIso}::timestamptz
      AND session.status IN ('published', 'registration-open')
      AND poster.status = 'active'
      AND (post.team_entry_id IS NULL OR entry.status = 'assembling')
      AND (
        post.team_entry_id IS NOT NULL OR NOT EXISTS (
          SELECT 1 FROM team_entries taken
          JOIN registrations taken_registration ON taken_registration.id = taken.registration_id
          WHERE taken_registration.division_id = post.division_id
            AND taken_registration.status IN ('pending', 'confirmed', 'waitlisted', 'checked-in')
            AND taken.status IN ('assembling', 'ready', 'confirmed')
            AND (
              taken_registration.person_id = post.person_id OR
              taken.roster @> jsonb_build_array(jsonb_build_object('personId', post.person_id::text, 'status', 'claimed'))
            )
        )
      )
      AND ${
        input.sessionId
          ? sql`post.session_id = ${input.sessionId}::uuid`
          : sessionNotInDemoClub(sql`post.session_id`)
      }
      AND ${input.divisionId ? sql`post.division_id = ${input.divisionId}::uuid` : sql`true`}
      AND ${
        input.mine
          ? sql`post.person_id IN (${sql.join(
              mineIds.map((id) => sql`${id}::uuid`),
              sql`, `,
            )})`
          : sql`true`
      }
      AND (
        ${query} = '' OR
        (
          coalesce(session.title, '') || ' ' || coalesce(division.name, '') || ' ' ||
          coalesce(venue.name, '') || ' ' || coalesce(venue.locality, '') || ' ' ||
          CASE WHEN poster.is_minor THEN split_part(poster.display_name, ' ', 1)
            ELSE coalesce(poster.display_name, '') || ' ' || coalesce(poster.home_market, '') END
        ) ILIKE ${`%${query}%`}
      )
    ORDER BY session.starts_at ASC, post.created_at DESC
    LIMIT ${Math.max(1, Math.min(50, input.limit))}
  `);
  const boardRows = rows.rows as unknown as BoardRow[];
  const disciplines = [...new Set(boardRows.map((row) => row.discipline))];
  const postIds = boardRows.map((row) => row.id);
  const [viewer, viewerRatings, viewerRequests] = await Promise.all([
    database.query.people.findFirst({
      where: eq(people.id, lookingId),
    }),
    disciplines.length
      ? database
          .select({ discipline: ratings.discipline, display: ratings.display })
          .from(ratings)
          .where(
            and(
              eq(ratings.personId, lookingId),
              inArray(
                ratings.discipline,
                disciplines as (typeof ratings.$inferSelect.discipline)[],
              ),
            ),
          )
      : Promise.resolve([]),
    postIds.length
      ? database
          .select({
            id: eventPartnerRequests.id,
            postId: eventPartnerRequests.postId,
            status: eventPartnerRequests.status,
          })
          .from(eventPartnerRequests)
          .where(
            and(
              eq(eventPartnerRequests.personId, lookingId),
              inArray(eventPartnerRequests.postId, postIds),
            ),
          )
      : Promise.resolve([]),
  ]);
  const requestByPost = new Map(
    viewerRequests.map((row) => [row.postId, row] as const),
  );
  const viewerRating = new Map(
    viewerRatings.map(
      (row) => [row.discipline as string, row.display] as const,
    ),
  );
  const views = boardRows.map((row): PartnerPostView => {
    const settings = row.settings ?? {};
    const own =
      row.person_id === lookingId ||
      (input.mine === true && mineIds.includes(row.person_id));
    const request = requestByPost.get(row.id);
    const fit: PartnerFit = own
      ? {
          eligible: false,
          canRequest: false,
          needs: [],
          reasons: ["This is your post"],
        }
      : partnerFit({
          division: settings,
          postMinimum: row.rating_minimum,
          postMaximum: row.rating_maximum,
          posterIsMinor: row.poster_is_minor,
          person: {
            rating: viewerRating.get(row.discipline) ?? 1,
            birthDate: viewer?.birthDate,
            genderCategory: viewer?.genderCategory,
            isMinor: viewer?.isMinor ?? true,
          },
          approved: request?.status === "approved",
          asOf: new Date(row.starts_at),
        });
    const place = [row.locality, row.administrative_area]
      .filter(Boolean)
      .join(", ");
    return {
      id: row.id,
      kind: row.team_entry_id ? "team" : "player",
      own,
      event: {
        sessionId: row.session_id,
        title: row.title,
        slug: row.slug,
        startsAt: iso(row.starts_at),
        timezone: row.timezone,
        ...(row.venue_name ? { venueName: row.venue_name } : {}),
        ...(place ? { place } : {}),
      },
      division: {
        id: row.division_id,
        name: row.division_name,
        teamSize: row.team_size,
        ...(settings.gender ? { gender: settings.gender } : {}),
        ...(settings.ageMinimum !== undefined
          ? { ageMinimum: settings.ageMinimum }
          : {}),
        ...(settings.ageMaximum !== undefined
          ? { ageMaximum: settings.ageMaximum }
          : {}),
        ...(settings.ratingMinimum !== undefined
          ? { ratingMinimum: settings.ratingMinimum }
          : {}),
        ...(settings.ratingMaximum !== undefined
          ? { ratingMaximum: settings.ratingMaximum }
          : {}),
      },
      poster: row.poster_is_minor
        ? {
            id: row.person_id,
            junior: true,
            displayName: juniorDisplayName(row.display_name),
            ...(row.rating != null ? { rating: row.rating } : {}),
          }
        : {
            id: row.person_id,
            junior: false,
            displayName: row.display_name,
            ...(row.handle ? { handle: row.handle } : {}),
            ...(row.avatar_url ? { avatarUrl: row.avatar_url } : {}),
            ...(row.home_market ? { homeMarket: row.home_market } : {}),
            ...(row.rating != null ? { rating: row.rating } : {}),
          },
      openPlaces: row.team_entry_id
        ? openPlaces({
            expectedTeamSize: row.expected_team_size ?? row.team_size,
            roster: row.roster ?? [],
          })
        : Math.max(1, row.team_size - 1),
      ...(row.rating_minimum != null
        ? { ratingMinimum: row.rating_minimum }
        : {}),
      ...(row.rating_maximum != null
        ? { ratingMaximum: row.rating_maximum }
        : {}),
      ...(row.note ? { note: row.note } : {}),
      expiresAt: iso(row.expires_at),
      fit,
      ...(request
        ? {
            request: {
              id: request.id,
              status: request.status as PartnerRequestStatus,
            },
          }
        : {}),
    };
  });
  return input.fitsMe
    ? views.filter((view) => view.own || view.fit.eligible)
    : views;
}

/** Email (where we have an address) and an in-app message to each person. */
async function notifyPeople(input: {
  readonly personIds: readonly string[];
  readonly kind: string;
  readonly subject: string;
  readonly body: string;
  readonly idempotencyKey: string;
  readonly organizationId: string | null;
  readonly now: Date;
}) {
  if (!input.personIds.length) return;
  const database = getDatabase();
  const recipients = await database.query.people.findMany({
    where: inArray(people.id, [...new Set(input.personIds)]),
  });
  for (const recipient of recipients) {
    const delivery = recipient.email
      ? await sendTransactionalEmail({
          organizationId: input.organizationId ?? undefined,
          personId: recipient.id,
          to: recipient.email,
          subject: input.subject,
          text: `Hi ${recipient.displayName},\n\n${input.body}`,
          idempotencyKey: `${input.idempotencyKey}:${recipient.id}`,
        }).catch(() => ({ sent: false, messageId: undefined }))
      : { sent: false, messageId: undefined };
    await database.insert(messages).values({
      id: crypto.randomUUID(),
      organizationId: input.organizationId,
      recipientPersonId: recipient.id,
      guardianCopyPersonIds: [],
      channel: recipient.email ? "email" : "in-app",
      kind: input.kind,
      subject: input.subject,
      body: input.body,
      status: recipient.email ? (delivery.sent ? "sent" : "failed") : "queued",
      providerMessageId: delivery.messageId,
      scheduledAt: input.now,
      sentAt: delivery.sent ? input.now : undefined,
    });
  }
}

/** The poster, or a junior poster's verified guardians, are told. */
async function posterRecipients(posterId: string) {
  const poster = await getDatabase().query.people.findFirst({
    where: eq(people.id, posterId),
  });
  if (!poster) return [];
  return poster.isMinor ? await verifiedGuardianIds(poster.id) : [poster.id];
}

async function eventOrganizationId(sessionId: string) {
  const row = (
    await getDatabase().execute(sql`
      SELECT coalesce(program.organization_id, event_type.organization_id, venue.organization_id) AS organization_id
      FROM sessions session
      LEFT JOIN programs program ON program.id = session.program_id
      LEFT JOIN event_types event_type ON event_type.id = session.event_type_id
      LEFT JOIN venues venue ON venue.id = session.venue_id
      WHERE session.id = ${sessionId}::uuid
    `)
  ).rows[0] as { organization_id: string | null } | undefined;
  return row?.organization_id ?? null;
}

type OpenPostContext = {
  readonly post: typeof eventPartnerPosts.$inferSelect;
  readonly context: Awaited<ReturnType<typeof loadDivisionContext>>;
  readonly player: typeof people.$inferSelect;
  readonly poster: typeof people.$inferSelect;
  readonly fit: PartnerFit;
};

/** A post that can still be answered, and how the player fits it. */
async function openPostFor(input: {
  readonly actor: ApiActor;
  readonly postId: string;
  readonly subjectPersonId?: string;
  readonly now: Date;
}): Promise<OpenPostContext> {
  const database = requireDatabase();
  const post = await database.query.eventPartnerPosts.findFirst({
    where: eq(eventPartnerPosts.id, input.postId),
  });
  if (!post)
    boardError("This partner board post was not found.", "EVENT_NOT_FOUND");
  if (post.status !== "open" || post.expiresAt <= input.now) {
    boardError(
      "This player has already found a partner or the post has ended.",
    );
  }
  const player = await actingFor(input.actor, input.subjectPersonId);
  if (post.personId === player.id) {
    boardError("This is your own post.");
  }
  const context = await loadDivisionContext(post.divisionId);
  if (
    !(OPEN_SESSION as readonly string[]).includes(context.sessionStatus) ||
    context.startsAt <= input.now ||
    context.deadline <= input.now
  ) {
    boardError("Registration for this event has closed.");
  }
  const [{ rating }, poster, approved] = await Promise.all([
    personWithRating(player.id, context.discipline),
    database.query.people.findFirst({ where: eq(people.id, post.personId) }),
    database.query.eventPartnerRequests.findFirst({
      where: and(
        eq(eventPartnerRequests.postId, post.id),
        eq(eventPartnerRequests.personId, player.id),
        eq(eventPartnerRequests.status, "approved"),
      ),
    }),
  ]);
  if (!poster)
    boardError("This partner board post was not found.", "EVENT_NOT_FOUND");
  const fit = partnerFit({
    division: (context.settings ?? {}) as DivisionSettings,
    postMinimum: post.ratingMinimum,
    postMaximum: post.ratingMaximum,
    posterIsMinor: poster.isMinor,
    person: {
      rating,
      birthDate: player.birthDate,
      genderCategory: player.genderCategory,
      isMinor: player.isMinor,
    },
    approved: Boolean(approved),
    asOf: context.startsAt,
  });
  return { post, context, player, poster, fit };
}

/**
 * Team up with a post. A registered team is joined directly (the claim
 * checks the division's rules); a free agent is registered with, or invited
 * to the joiner's own team. A guardian teams up for their junior.
 */
export async function joinPartnerPost(input: {
  readonly actor: ApiActor;
  readonly postId: string;
  readonly subjectPersonId?: string;
  readonly applicationOrigin: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<PartnerPostJoinResult> {
  const database = requireDatabase();
  const { post, context, player, fit } = await openPostFor(input);
  if (!fit.eligible) {
    boardError(
      fit.canRequest
        ? `Ask to team up instead: ${fit.reasons.join(". ")}.`
        : `You can't team up with this post: ${fit.reasons.join(". ")}.`,
      "EVENT_NOT_CHECKOUT_ELIGIBLE",
    );
  }
  const playerId = player.id;
  const playerName = shownName(player);
  const organizationId = await eventOrganizationId(context.sessionId);

  if (!post.teamEntryId) {
    // A free agent. If the joiner already has a team here with a place
    // free, invite the free agent to it; otherwise register with them.
    if (await claimedElsewhere(playerId, post.divisionId)) {
      boardError("You're already on a team in this division.");
    }
    const mine = await captainEntry(playerId, post.divisionId);
    if (!mine) {
      return {
        next: "register",
        eventSlug: context.slug,
        divisionId: post.divisionId,
        postId: post.id,
      };
    }
    if (mine.status !== "assembling" || openPlaces(mine) === 0) {
      boardError("Your team in this division is already complete.");
    }
    if (mine.roster.length >= mine.expectedTeamSize - 1) {
      boardError(
        "Every open place on your team is already offered to someone. Change your roster on your team page first.",
      );
    }
    const poster = await database.query.people.findFirst({
      where: eq(people.id, post.personId),
    });
    await updateTeamEntryRoster({
      actor: { ...input.actor, ...(organizationId ? { organizationId } : {}) },
      claimToken: mine.claimToken,
      roster: [
        ...mine.roster.map((member) => ({
          ...(member.personId ? { personId: member.personId } : {}),
          ...(member.inviteTarget ? { inviteTarget: member.inviteTarget } : {}),
          ...(member.displayName ? { displayName: member.displayName } : {}),
        })),
        {
          personId: post.personId,
          displayName: poster ? shownName(poster) : undefined,
        },
      ],
      applicationOrigin: input.applicationOrigin,
      requestId: input.requestId,
      ipAddress: input.ipAddress,
      now: input.now,
    });
    return { next: "invited", claimToken: mine.claimToken };
  }

  const entry = await database.query.teamEntries.findFirst({
    where: eq(teamEntries.id, post.teamEntryId),
  });
  if (!entry || entry.status !== "assembling" || openPlaces(entry) === 0) {
    boardError("This team has already found its partner.");
  }
  if (
    entry.roster.some(
      (member) => member.personId === playerId && member.status === "claimed",
    )
  ) {
    boardError("You're already on this team.");
  }
  if (await onTeamInDivision(playerId, post.divisionId)) {
    boardError("You're already on a team in this division.");
  }
  // The same rules a captain's invitation is checked against, before the
  // roster changes.
  await evaluateRegistrationForSession({
    actor: input.actor,
    sessionId: context.sessionId,
    divisionId: post.divisionId,
    subjectPersonId: playerId,
    inviteCodes: [],
    entryRole: "teammate",
    now: input.now,
  });
  const hasOpenSlot = entry.roster.some(
    (member) => member.status !== "claimed",
  );
  if (!hasOpenSlot) {
    await database
      .update(teamEntries)
      .set({
        roster: [
          ...entry.roster,
          {
            personId: playerId,
            displayName: playerName,
            status: "selected",
            deliveryChannel: "in-app",
          },
        ],
        updatedAt: input.now,
      })
      .where(
        and(
          eq(teamEntries.id, entry.id),
          // The place is claimed below, on the roster as it is then.
          sql`${teamEntries.roster} = ${JSON.stringify(entry.roster)}::jsonb`,
        ),
      );
  }
  const summary: TeamClaimSummary = await claimTeamEntry({
    actor: input.actor,
    claimToken: entry.claimToken,
    ...(playerId === input.actor.personId ? {} : { subjectPersonId: playerId }),
    requestId: input.requestId,
    ipAddress: input.ipAddress,
    now: input.now,
  });
  const after = await database.query.teamEntries.findFirst({
    where: eq(teamEntries.id, entry.id),
  });
  const remaining = after ? openPlaces(after) : 0;
  if (remaining === 0) {
    await database
      .update(eventPartnerPosts)
      .set({
        status: "filled",
        filledByPersonId: playerId,
        filledAt: input.now,
        updatedAt: input.now,
      })
      .where(
        and(
          eq(eventPartnerPosts.id, post.id),
          eq(eventPartnerPosts.status, "open"),
        ),
      );
    await database
      .update(eventPartnerRequests)
      .set({ status: "expired", updatedAt: input.now })
      .where(
        and(
          eq(eventPartnerRequests.postId, post.id),
          eq(eventPartnerRequests.status, "pending"),
        ),
      );
  }
  await database.insert(auditLog).values({
    actorPersonId: input.actor.personId,
    actorType: "person",
    action: "partner-post.joined",
    entityType: "partner-post",
    entityId: post.id,
    reason:
      playerId === input.actor.personId
        ? "A player took the open place on a team from the partner board."
        : "A verified guardian took the open place on a team for their junior.",
    traceId: input.requestId,
    ipAddress: input.ipAddress,
    createdAt: input.now,
  });
  const teamComplete =
    after?.status === "ready" || after?.status === "confirmed";
  await notifyPeople({
    personIds: await posterRecipients(post.personId),
    kind: "event-partner-joined",
    subject: `${playerName} teamed up for ${context.title}`,
    body: `${playerName} found the partner board post and took the open place on the ${context.divisionName} team. ${
      teamComplete
        ? "The team is complete."
        : "The team stays pending until every teammate has accepted and every spot is paid."
    } ${canonicalPublicWebUrl(`/events/${context.slug}`)}`,
    idempotencyKey: `partner-post-joined:${post.id}:${playerId}`,
    organizationId,
    now: input.now,
  }).catch(() => undefined);
  return {
    next: "pay-or-done",
    claimToken: entry.claimToken,
    paymentRequired: summary.paymentRequired,
    teamComplete,
  };
}

/**
 * Ask to team up when joining directly is not allowed: outside the poster's
 * Duna Rating range, or an adult asking to partner a junior. One request
 * per player per post.
 */
export async function requestPartnerPost(input: {
  readonly actor: ApiActor;
  readonly postId: string;
  readonly subjectPersonId?: string;
  readonly note?: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<{ readonly id: string; readonly status: PartnerRequestStatus }> {
  const database = requireDatabase();
  const { post, context, player, fit } = await openPostFor(input);
  if (fit.eligible) {
    boardError(
      "You fit this post, so you can team up directly.",
      "EVENT_NOT_CHECKOUT_ELIGIBLE",
    );
  }
  if (!fit.canRequest) {
    boardError(
      `You can't team up with this post: ${fit.reasons.join(". ")}.`,
      "EVENT_NOT_CHECKOUT_ELIGIBLE",
    );
  }
  // Asking to take a place on a team needs the player to be on no team
  // here; asking a free agent to join your own team only needs you not to
  // hold a place on someone else's.
  if (
    post.teamEntryId
      ? await onTeamInDivision(player.id, post.divisionId)
      : await claimedElsewhere(player.id, post.divisionId)
  ) {
    boardError("You're already on a team in this division.");
  }
  const existing = await database.query.eventPartnerRequests.findFirst({
    where: and(
      eq(eventPartnerRequests.postId, post.id),
      eq(eventPartnerRequests.personId, player.id),
    ),
  });
  if (existing) {
    boardError(
      existing.status === "declined"
        ? "This request was declined, so you can't ask again."
        : "You've already asked to team up with this post.",
    );
  }
  const note = input.note?.trim().slice(0, PARTNER_POST_NOTE_MAX) || null;
  const created = await database
    .insert(eventPartnerRequests)
    .values({
      postId: post.id,
      personId: player.id,
      requestedByPersonId: input.actor.personId,
      needs: [...fit.needs],
      note,
      status: "pending",
      createdAt: input.now,
      updatedAt: input.now,
    })
    .onConflictDoNothing()
    .returning({ id: eventPartnerRequests.id });
  if (!created[0]) {
    boardError("You've already asked to team up with this post.");
  }
  await database.insert(auditLog).values({
    actorPersonId: input.actor.personId,
    actorType: "person",
    action: "partner-request.created",
    entityType: "partner-request",
    entityId: created[0].id,
    reason: `Asked to team up from the partner board (${fit.needs.join(", ")}).`,
    traceId: input.requestId,
    ipAddress: input.ipAddress,
    createdAt: input.now,
  });
  const playerName = shownName(player);
  const guardianNeeded = fit.needs.includes("guardian");
  await notifyPeople({
    personIds: await requestDeciders(post),
    kind: "event-partner-request",
    subject: `${playerName} asked to team up for ${context.title}`,
    body: `${playerName} would like to partner on the ${context.divisionName} team. ${
      guardianNeeded
        ? "They are an adult and the post is a junior's, so a parent or guardian decides."
        : `They are outside the Duna Rating range you asked for (${formatRange(post.ratingMinimum, post.ratingMaximum)}).`
    }${note ? ` Their note: "${note}"` : ""} Approve or decline on the partner board: ${canonicalPublicWebUrl("/app/partners")}`,
    idempotencyKey: `partner-request:${created[0].id}`,
    organizationId: await eventOrganizationId(context.sessionId),
    now: input.now,
  }).catch(() => undefined);
  return { id: created[0].id, status: "pending" };
}

/** The poster (or a junior poster's verified guardian) approves or declines. */
export async function decidePartnerRequest(input: {
  readonly actor: ApiActor;
  readonly requestId: string;
  readonly approve: boolean;
  readonly traceId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<{ readonly status: PartnerRequestStatus }> {
  const database = requireDatabase();
  const request = await database.query.eventPartnerRequests.findFirst({
    where: eq(eventPartnerRequests.id, input.requestId),
  });
  if (!request) boardError("This request was not found.", "EVENT_NOT_FOUND");
  const post = await database.query.eventPartnerPosts.findFirst({
    where: eq(eventPartnerPosts.id, request.postId),
  });
  if (!post) boardError("This request was not found.", "EVENT_NOT_FOUND");
  const deciders = await requestDeciders(post);
  if (!deciders.includes(input.actor.personId)) {
    boardError(
      "Only the player who posted, or a junior's parent or guardian, can decide this request.",
      "EVENT_NOT_CHECKOUT_ELIGIBLE",
    );
  }
  if (
    input.approve &&
    (post.status !== "open" || post.expiresAt <= input.now)
  ) {
    boardError("This post has ended, so the request can't be approved.");
  }
  const status = input.approve ? "approved" : "declined";
  const moved = await database
    .update(eventPartnerRequests)
    .set({
      status,
      decidedByPersonId: input.actor.personId,
      decidedAt: input.now,
      updatedAt: input.now,
    })
    .where(
      and(
        eq(eventPartnerRequests.id, request.id),
        eq(eventPartnerRequests.status, "pending"),
      ),
    )
    .returning({ id: eventPartnerRequests.id });
  if (!moved.length) {
    boardError("This request has already been decided or withdrawn.");
  }
  await database.insert(auditLog).values({
    actorPersonId: input.actor.personId,
    actorType: "person",
    action: `partner-request.${status}`,
    entityType: "partner-request",
    entityId: request.id,
    reason: request.needs.includes("guardian")
      ? `A junior's verified guardian ${status} an adult partner.`
      : `The poster ${status} a request from outside their Duna Rating range.`,
    traceId: input.traceId,
    ipAddress: input.ipAddress,
    createdAt: input.now,
  });
  const context = await loadDivisionContext(post.divisionId);
  await notifyPeople({
    personIds: [request.requestedByPersonId],
    kind: "event-partner-request-decided",
    subject: input.approve
      ? `You can team up for ${context.title}`
      : `Your partner request for ${context.title}`,
    body: input.approve
      ? `Your request to partner on the ${context.divisionName} team was approved. Take the place from the partner board before registration closes: ${canonicalPublicWebUrl("/app/partners")}`
      : `Your request to partner on the ${context.divisionName} team was declined. There are other players looking on the partner board: ${canonicalPublicWebUrl("/app/partners")}`,
    idempotencyKey: `partner-request-decided:${request.id}`,
    organizationId: await eventOrganizationId(context.sessionId),
    now: input.now,
  }).catch(() => undefined);
  return { status };
}

/** The player (or the guardian who asked) withdraws a pending request. */
export async function withdrawPartnerRequest(input: {
  readonly actor: ApiActor;
  readonly requestId: string;
  readonly now: Date;
}): Promise<{ readonly withdrawn: boolean }> {
  const database = requireDatabase();
  const moved = await database
    .update(eventPartnerRequests)
    .set({ status: "withdrawn", updatedAt: input.now })
    .where(
      and(
        eq(eventPartnerRequests.id, input.requestId),
        eq(eventPartnerRequests.status, "pending"),
        or(
          eq(eventPartnerRequests.requestedByPersonId, input.actor.personId),
          eq(eventPartnerRequests.personId, input.actor.personId),
        ),
      ),
    )
    .returning({ id: eventPartnerRequests.id });
  return { withdrawn: moved.length > 0 };
}

/**
 * Requests on the signed-in person's posts (and their juniors'), and the
 * requests they made. Juniors are shown by first name and last initial.
 */
export async function listPartnerRequests(input: {
  readonly actor: ApiActor;
  readonly now: Date;
}): Promise<{
  readonly incoming: readonly PartnerRequestView[];
  readonly outgoing: readonly PartnerRequestView[];
}> {
  if (!process.env.DATABASE_URL) return { incoming: [], outgoing: [] };
  const database = getDatabase();
  const juniors = await partnerJuniors(input.actor);
  const mine = [input.actor.personId, ...juniors.map((junior) => junior.id)];
  const rows = await database.execute(sql`
    SELECT
      request.id, request.post_id, request.status, request.needs, request.note,
      request.created_at, request.requested_by_person_id,
      post.person_id AS poster_id, post.division_id,
      session.title, session.slug, division.name AS division_name,
      player.id AS player_id, player.display_name AS player_name,
      player.is_minor AS player_is_minor,
      poster.display_name AS poster_name, poster.is_minor AS poster_is_minor,
      rating.display AS player_rating
    FROM event_partner_requests request
    JOIN event_partner_posts post ON post.id = request.post_id
    JOIN sessions session ON session.id = post.session_id
    JOIN divisions division ON division.id = post.division_id
    JOIN people player ON player.id = request.person_id
    JOIN people poster ON poster.id = post.person_id
    LEFT JOIN ratings rating
      ON rating.person_id = request.person_id AND rating.discipline = division.discipline
    WHERE (
      post.person_id IN (${sql.join(
        mine.map((id) => sql`${id}::uuid`),
        sql`, `,
      )})
      OR request.person_id IN (${sql.join(
        mine.map((id) => sql`${id}::uuid`),
        sql`, `,
      )})
      OR request.requested_by_person_id = ${input.actor.personId}::uuid
    )
      AND session.starts_at > ${input.now.toISOString()}::timestamptz
    ORDER BY request.created_at DESC
    LIMIT 50
  `);
  type Row = {
    id: string;
    post_id: string;
    status: PartnerRequestStatus;
    needs: PartnerRequestNeed[] | string;
    note: string | null;
    created_at: Date | string;
    requested_by_person_id: string;
    poster_id: string;
    division_id: string;
    title: string;
    slug: string;
    division_name: string;
    player_id: string;
    player_name: string;
    player_is_minor: boolean;
    poster_name: string;
    poster_is_minor: boolean;
    player_rating: number | null;
  };
  const incoming: PartnerRequestView[] = [];
  const outgoing: PartnerRequestView[] = [];
  for (const row of rows.rows as unknown as Row[]) {
    const needs = (
      Array.isArray(row.needs)
        ? row.needs
        : String(row.needs).replace(/[{}]/g, "").split(",").filter(Boolean)
    ) as PartnerRequestNeed[];
    const onMyPost = mine.includes(row.poster_id);
    const canDecide =
      row.status === "pending" &&
      (row.poster_is_minor
        ? juniors.some((junior) => junior.id === row.poster_id)
        : row.poster_id === input.actor.personId);
    const view: PartnerRequestView = {
      id: row.id,
      postId: row.post_id,
      status: row.status,
      needs,
      ...(row.note ? { note: row.note } : {}),
      createdAt: iso(row.created_at),
      event: { title: row.title, slug: row.slug },
      division: { id: row.division_id, name: row.division_name },
      player: {
        id: row.player_id,
        junior: row.player_is_minor,
        displayName: row.player_is_minor
          ? juniorDisplayName(row.player_name)
          : row.player_name,
        ...(row.player_rating != null ? { rating: row.player_rating } : {}),
      },
      poster: {
        id: row.poster_id,
        junior: row.poster_is_minor,
        displayName: row.poster_is_minor
          ? juniorDisplayName(row.poster_name)
          : row.poster_name,
      },
      canDecide,
    };
    if (onMyPost) incoming.push(view);
    else outgoing.push(view);
  }
  return { incoming, outgoing };
}

/**
 * Ends posts that can no longer be answered: registration closed, the
 * team is complete or gone, or the free agent is now on a team. Run by the
 * event operations cron.
 */
export async function sweepPartnerPosts(input: { readonly now: Date }) {
  if (!process.env.DATABASE_URL) return { expired: 0, filled: 0 };
  const database = getDatabase();
  const expired = await database
    .update(eventPartnerPosts)
    .set({ status: "expired", updatedAt: input.now })
    .where(
      and(
        eq(eventPartnerPosts.status, "open"),
        lte(eventPartnerPosts.expiresAt, input.now),
      ),
    )
    .returning({ id: eventPartnerPosts.id });
  // A post whose team was cancelled or withdrawn did not find a partner:
  // it ends as expired, never as "found a partner". (TLA+ PartnerBoard,
  // FilledMeansPartnered.)
  const ended = await database.execute(sql`
    UPDATE event_partner_posts post
    SET status = 'expired', updated_at = ${input.now.toISOString()}::timestamptz
    WHERE post.status = 'open' AND post.team_entry_id IS NOT NULL AND (
      NOT EXISTS (
        SELECT 1 FROM team_entries entry WHERE entry.id = post.team_entry_id
      ) OR EXISTS (
        SELECT 1 FROM team_entries entry
        WHERE entry.id = post.team_entry_id
          AND entry.status IN ('cancelled', 'expired')
      )
    )
    RETURNING post.id
  `);
  const filled = await database.execute(sql`
    UPDATE event_partner_posts post
    SET status = 'filled', filled_at = ${input.now.toISOString()}::timestamptz,
        updated_at = ${input.now.toISOString()}::timestamptz
    WHERE post.status = 'open' AND (
      (post.team_entry_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM team_entries entry
        WHERE entry.id = post.team_entry_id
          AND entry.status IN ('ready', 'confirmed')
      ))
      OR (post.team_entry_id IS NULL AND EXISTS (
        SELECT 1 FROM team_entries taken
        JOIN registrations taken_registration ON taken_registration.id = taken.registration_id
        WHERE taken_registration.division_id = post.division_id
          AND taken_registration.status IN ('pending', 'confirmed', 'waitlisted', 'checked-in')
          AND taken.status IN ('assembling', 'ready', 'confirmed')
          AND (
            taken_registration.person_id = post.person_id OR
            taken.roster @> jsonb_build_array(jsonb_build_object('personId', post.person_id::text, 'status', 'claimed'))
          )
      ))
    )
    RETURNING post.id
  `);
  await database.execute(sql`
    UPDATE event_partner_requests request
    SET status = 'expired', updated_at = ${input.now.toISOString()}::timestamptz
    WHERE request.status = 'pending' AND EXISTS (
      SELECT 1 FROM event_partner_posts post
      WHERE post.id = request.post_id AND post.status <> 'open'
    )
  `);
  return {
    expired: expired.length + ended.rows.length,
    filled: filled.rows.length,
  };
}
