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
 *   outside it cannot team up from the board.
 * - Posts end when the poster closes them, when registration closes, or
 *   when the team has no open place left. Juniors find partners through
 *   their club, not on a public board: posting and joining are for adults.
 * - Showcase demo clubs' posts appear on that event's own board only, never
 *   on the Duna-wide board.
 */
import {
  auditLog,
  divisions,
  eventBlueprints,
  eventPartnerPosts,
  getDatabase,
  messages,
  people,
  ratings,
  registrations,
  sessions,
  teamEntries,
} from "@duna/db";
import { evaluateDivisionCriteria } from "@duna/core";
import { and, eq, inArray, lte, sql } from "drizzle-orm";
import {
  CheckoutError,
  claimTeamEntry,
  updateTeamEntryRoster,
  type TeamClaimSummary,
} from "../../checkout";
import { evaluateRegistrationForSession } from "../../commerce";
import type { ApiActor } from "../../context";
import { sessionNotInDemoClub } from "../../demo-workspaces";
import { canonicalPublicWebUrl } from "../../public-web-url";
import { sendTransactionalEmail } from "../../resend";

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
  readonly fit: {
    readonly eligible: boolean;
    readonly reasons: readonly string[];
  };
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

/** The division's own rules, tightened by the poster's Duna Rating range. */
export function partnerFit(input: {
  readonly division: DivisionSettings;
  readonly postMinimum?: number | null;
  readonly postMaximum?: number | null;
  readonly person: {
    readonly rating: number;
    readonly birthDate?: string | null;
    readonly genderCategory?: string | null;
    readonly isMinor: boolean;
  };
  readonly asOf: Date;
}): { readonly eligible: boolean; readonly reasons: readonly string[] } {
  const division = evaluateDivisionCriteria({
    criteria: input.division,
    participant: input.person,
    asOf: input.asOf,
  });
  const reasons = [...division.reasons];
  const outside =
    (input.postMinimum != null && input.person.rating < input.postMinimum) ||
    (input.postMaximum != null && input.person.rating > input.postMaximum);
  if (outside) {
    reasons.push(
      `Looking for a partner rated ${formatRange(input.postMinimum, input.postMaximum)}`,
    );
  }
  if (input.person.isMinor) {
    reasons.push("Junior players find partners through their club");
  }
  return { eligible: reasons.length === 0, reasons };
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

export function openPlaces(entry: {
  readonly expectedTeamSize: number;
  readonly roster: Roster;
}): number {
  const claimed = entry.roster.filter(
    (member) => member.status === "claimed",
  ).length;
  return Math.max(0, entry.expectedTeamSize - 1 - claimed);
}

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
  const { person } = await personWithRating(
    input.actor.personId,
    context.discipline,
  );
  if (person.isMinor) {
    boardError(
      "Junior players find partners through their club, not on the public partner board.",
    );
  }
  const entry = await captainEntry(input.actor.personId, input.divisionId);
  let teamEntryId: string | null = null;
  if (entry) {
    if (entry.status !== "assembling" || openPlaces(entry) === 0) {
      boardError("Your team in this division is already complete.");
    }
    teamEntryId = entry.id;
  } else {
    if (await claimedElsewhere(input.actor.personId, input.divisionId)) {
      boardError("You're already on a team in this division.");
    }
    // A free agent must be able to enter: the same rules as a teammate.
    await evaluateRegistrationForSession({
      actor: input.actor,
      sessionId: context.sessionId,
      divisionId: input.divisionId,
      subjectPersonId: input.actor.personId,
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
    expiresAt: context.deadline,
    updatedAt: input.now,
  };
  const existing = await database.query.eventPartnerPosts.findFirst({
    where: and(
      eq(eventPartnerPosts.divisionId, input.divisionId),
      eq(eventPartnerPosts.personId, input.actor.personId),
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
            personId: input.actor.personId,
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
    reason: teamEntryId
      ? "A registered player asked for a teammate on the partner board."
      : "A free agent asked for a partner on the partner board.",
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
  const closed = await database
    .update(eventPartnerPosts)
    .set({ status: "closed", updatedAt: input.now })
    .where(
      and(
        eq(eventPartnerPosts.id, input.postId),
        eq(eventPartnerPosts.personId, input.actor.personId),
        eq(eventPartnerPosts.status, "open"),
      ),
    )
    .returning({ id: eventPartnerPosts.id });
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
      poster.display_name, poster.handle, poster.avatar_url, poster.home_market,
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
      AND poster.is_minor = false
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
      AND ${input.mine ? sql`post.person_id = ${input.actor.personId}::uuid` : sql`true`}
      AND (
        ${query} = '' OR
        (
          coalesce(session.title, '') || ' ' || coalesce(division.name, '') || ' ' ||
          coalesce(venue.name, '') || ' ' || coalesce(venue.locality, '') || ' ' ||
          coalesce(poster.display_name, '') || ' ' || coalesce(poster.home_market, '')
        ) ILIKE ${`%${query}%`}
      )
    ORDER BY session.starts_at ASC, post.created_at DESC
    LIMIT ${Math.max(1, Math.min(50, input.limit))}
  `);
  const boardRows = rows.rows as unknown as BoardRow[];
  const disciplines = [...new Set(boardRows.map((row) => row.discipline))];
  const [viewer, viewerRatings] = await Promise.all([
    database.query.people.findFirst({
      where: eq(people.id, input.actor.personId),
    }),
    disciplines.length
      ? database
          .select({ discipline: ratings.discipline, display: ratings.display })
          .from(ratings)
          .where(
            and(
              eq(ratings.personId, input.actor.personId),
              inArray(
                ratings.discipline,
                disciplines as (typeof ratings.$inferSelect.discipline)[],
              ),
            ),
          )
      : Promise.resolve([]),
  ]);
  const viewerRating = new Map(
    viewerRatings.map(
      (row) => [row.discipline as string, row.display] as const,
    ),
  );
  const views = boardRows.map((row): PartnerPostView => {
    const settings = row.settings ?? {};
    const own = row.person_id === input.actor.personId;
    const fit = own
      ? { eligible: false, reasons: ["This is your post"] }
      : partnerFit({
          division: settings,
          postMinimum: row.rating_minimum,
          postMaximum: row.rating_maximum,
          person: {
            rating: viewerRating.get(row.discipline) ?? 1,
            birthDate: viewer?.birthDate,
            genderCategory: viewer?.genderCategory,
            isMinor: viewer?.isMinor ?? true,
          },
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
      poster: {
        id: row.person_id,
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
    };
  });
  return input.fitsMe
    ? views.filter((view) => view.own || view.fit.eligible)
    : views;
}

async function notifyPoster(input: {
  readonly posterId: string;
  readonly joinerName: string;
  readonly eventTitle: string;
  readonly eventSlug: string;
  readonly divisionName: string;
  readonly teamComplete: boolean;
  readonly postId: string;
  readonly organizationId: string | null;
  readonly now: Date;
}) {
  const database = getDatabase();
  const poster = await database.query.people.findFirst({
    where: eq(people.id, input.posterId),
  });
  if (!poster) return;
  const subject = `${input.joinerName} teamed up with you for ${input.eventTitle}`;
  const body = `${input.joinerName} found your partner board post and took the open place on your ${input.divisionName} team. ${
    input.teamComplete
      ? "Your team is complete."
      : "Your team stays pending until every teammate has accepted and every spot is paid."
  } ${canonicalPublicWebUrl(`/events/${input.eventSlug}`)}`;
  const delivery = poster.email
    ? await sendTransactionalEmail({
        organizationId: input.organizationId ?? undefined,
        personId: poster.id,
        to: poster.email,
        subject,
        text: `Hi ${poster.displayName},\n\n${body}`,
        idempotencyKey: `partner-post-joined:${input.postId}:${input.joinerName}`,
      }).catch(() => ({ sent: false, messageId: undefined }))
    : { sent: false, messageId: undefined };
  await database.insert(messages).values({
    id: crypto.randomUUID(),
    organizationId: input.organizationId,
    recipientPersonId: poster.id,
    guardianCopyPersonIds: [],
    channel: poster.email ? "email" : "in-app",
    kind: "event-partner-joined",
    subject,
    body,
    status: poster.email ? (delivery.sent ? "sent" : "failed") : "queued",
    providerMessageId: delivery.messageId,
    scheduledAt: input.now,
    sentAt: delivery.sent ? input.now : undefined,
  });
}

/**
 * Team up with a post. A registered team is joined directly (the claim
 * checks the division's rules); a free agent is registered with, or invited
 * to the joiner's own team.
 */
export async function joinPartnerPost(input: {
  readonly actor: ApiActor;
  readonly postId: string;
  readonly applicationOrigin: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<PartnerPostJoinResult> {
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
  if (post.personId === input.actor.personId) {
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
  const { person, rating } = await personWithRating(
    input.actor.personId,
    context.discipline,
  );
  const fit = partnerFit({
    division: (context.settings ?? {}) as DivisionSettings,
    postMinimum: post.ratingMinimum,
    postMaximum: post.ratingMaximum,
    person: {
      rating,
      birthDate: person.birthDate,
      genderCategory: person.genderCategory,
      isMinor: person.isMinor,
    },
    asOf: context.startsAt,
  });
  if (!fit.eligible) {
    boardError(
      `You can't team up with this post: ${fit.reasons.join(". ")}.`,
      "EVENT_NOT_CHECKOUT_ELIGIBLE",
    );
  }
  const organizationRow = (
    await database.execute(sql`
      SELECT coalesce(program.organization_id, event_type.organization_id, venue.organization_id) AS organization_id
      FROM sessions session
      LEFT JOIN programs program ON program.id = session.program_id
      LEFT JOIN event_types event_type ON event_type.id = session.event_type_id
      LEFT JOIN venues venue ON venue.id = session.venue_id
      WHERE session.id = ${context.sessionId}::uuid
    `)
  ).rows[0] as { organization_id: string | null } | undefined;
  const organizationId = organizationRow?.organization_id ?? null;

  if (!post.teamEntryId) {
    // A free agent. If the joiner already has a team here with a place
    // free, invite the free agent to it; otherwise register with them.
    if (await claimedElsewhere(input.actor.personId, post.divisionId)) {
      boardError("You're already on a team in this division.");
    }
    const mine = await captainEntry(input.actor.personId, post.divisionId);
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
        { personId: post.personId, displayName: poster?.displayName },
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
      (member) =>
        member.personId === input.actor.personId && member.status === "claimed",
    )
  ) {
    boardError("You're already on this team.");
  }
  if (await claimedElsewhere(input.actor.personId, post.divisionId)) {
    boardError("You're already on a team in this division.");
  }
  // The same rules a captain's invitation is checked against, before the
  // roster changes.
  await evaluateRegistrationForSession({
    actor: input.actor,
    sessionId: context.sessionId,
    divisionId: post.divisionId,
    subjectPersonId: input.actor.personId,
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
            personId: input.actor.personId,
            displayName: input.actor.displayName,
            status: "selected",
            deliveryChannel: "in-app",
          },
        ],
        updatedAt: input.now,
      })
      .where(eq(teamEntries.id, entry.id));
  }
  const summary: TeamClaimSummary = await claimTeamEntry({
    actor: input.actor,
    claimToken: entry.claimToken,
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
        filledByPersonId: input.actor.personId,
        filledAt: input.now,
        updatedAt: input.now,
      })
      .where(
        and(
          eq(eventPartnerPosts.id, post.id),
          eq(eventPartnerPosts.status, "open"),
        ),
      );
  }
  await database.insert(auditLog).values({
    actorPersonId: input.actor.personId,
    actorType: "person",
    action: "partner-post.joined",
    entityType: "partner-post",
    entityId: post.id,
    reason: "A player took the open place on a team from the partner board.",
    traceId: input.requestId,
    ipAddress: input.ipAddress,
    createdAt: input.now,
  });
  await notifyPoster({
    posterId: post.personId,
    joinerName: input.actor.displayName,
    eventTitle: context.title,
    eventSlug: context.slug,
    divisionName: context.divisionName,
    teamComplete: after?.status === "ready" || after?.status === "confirmed",
    postId: post.id,
    organizationId,
    now: input.now,
  }).catch(() => undefined);
  return {
    next: "pay-or-done",
    claimToken: entry.claimToken,
    paymentRequired: summary.paymentRequired,
    teamComplete: after?.status === "ready" || after?.status === "confirmed",
  };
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
  const filled = await database.execute(sql`
    UPDATE event_partner_posts post
    SET status = 'filled', filled_at = ${input.now.toISOString()}::timestamptz,
        updated_at = ${input.now.toISOString()}::timestamptz
    WHERE post.status = 'open' AND (
      (post.team_entry_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM team_entries entry
        WHERE entry.id = post.team_entry_id AND entry.status = 'assembling'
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
  return { expired: expired.length, filled: filled.rows.length };
}
