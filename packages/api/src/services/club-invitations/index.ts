/**
 * Inviting a club's players and their parents to Duna
 * (docs/product/club-entries.md). A person presses send; links open for
 * whoever holds them, so a claim never gives power over a child by itself:
 * a parent's link to a new child stays pending until the club reviews it.
 */
import {
  clubEntries,
  clubEntryPlayers,
  clubEntryTeams,
  clubPlayerInvitations,
  clubTeamMembers,
  clubTeams,
  getDatabase,
  getTransactionalDatabase,
  guardianConsents,
  guardianships,
  organizations,
  people,
  sessions,
} from "@duna/db";
import { log } from "@duna/observability";
import {
  and,
  asc,
  eq,
  gt,
  inArray,
  isNull,
  lt,
  ne,
  or,
  sql,
} from "drizzle-orm";
import type { z } from "zod";
import type {
  clubInvitationAddressInputSchema,
  clubInvitationClaimInputSchema,
  ClubInvitationClaimResult,
  ClubInvitationList,
  ClubInvitationPage,
  ClubInvitationPerson,
  ClubInvitationSendResult,
} from "../../contracts/club-entries";
import { stableHash } from "../../canonical";
import {
  ageBandForAge,
  ageOnDate,
  GUARDIAN_CONSENT_DISCLOSURE,
  GUARDIAN_CONSENT_DISCLOSURE_VERSION,
} from "../../identity";
import { canonicalPublicWebUrl } from "../../public-web-url";
import { isResendConfigured, sendTransactionalEmail } from "../../resend";
import {
  audit,
  type ClubContext,
  ClubError,
  clubToday,
  type PersonContext,
} from "../club-teams/access";
import { linkToClub, replacePerson } from "../club-teams/people";
import { onTeamOn } from "../club-teams/teams";
import { describeEvent, loadEntryEvent } from "../club-entries/event";
import { clubLooks } from "../club-entries/read";
import { assertRecipient, invitationExpiry, saveAddresses } from "./addresses";
import { firstNameOf, invitationEmail } from "./email";

type Invitation = typeof clubPlayerInvitations.$inferSelect;

export interface InvitationScope {
  readonly entryId?: string;
  readonly clubTeamId?: string;
}

const SENDS_MAX = 5;
/** Pressed again within this time, nobody gets a second email. */
const AGAIN_AFTER_MS = 10 * 60_000;
/** A sender that stopped: another one may take the email over. */
const LEASE_MS = 2 * 60_000;
/** An email that could not leave for this long is reported as failed. */
const GIVE_UP_MS = 2 * 60 * 60_000;
const SENT_AT_ONCE = 20;

const invitationLink = (token: string) =>
  canonicalPublicWebUrl(`/join/club/${token}`);

interface RosterPerson {
  readonly personId: string;
  readonly displayName: string;
  readonly isMinor: boolean;
  readonly joined: boolean;
  readonly teamName: string;
  readonly clubTeamId: string | null;
  readonly jerseyNumber: number | null;
}

const joined = sql<boolean>`(${people.workosUserId} IS NOT NULL OR ${people.profileClaimStatus} = 'claimed')`;

/** The players in scope, once each, with the first team they are on. */
async function playersIn(
  context: ClubContext,
  scope: InvitationScope,
): Promise<RosterPerson[]> {
  const database = getDatabase();
  const who = {
    personId: people.id,
    displayName: people.displayName,
    isMinor: people.isMinor,
    joined,
  };
  let rows: RosterPerson[];
  if (scope.entryId) {
    rows = await database
      .select({
        ...who,
        teamName: clubEntryTeams.name,
        clubTeamId: clubEntryTeams.clubTeamId,
        jerseyNumber: clubEntryPlayers.jerseyNumber,
      })
      .from(clubEntryPlayers)
      .innerJoin(
        clubEntryTeams,
        eq(clubEntryTeams.id, clubEntryPlayers.entryTeamId),
      )
      .innerJoin(clubEntries, eq(clubEntries.id, clubEntryTeams.clubEntryId))
      .innerJoin(people, eq(people.id, clubEntryPlayers.personId))
      .where(
        and(
          eq(clubEntries.id, scope.entryId),
          eq(clubEntries.organizationId, context.organizationId),
          isNull(clubEntryTeams.withdrawnAt),
        ),
      )
      .orderBy(
        asc(clubEntryTeams.createdAt),
        asc(clubEntryPlayers.jerseyNumber),
        asc(people.displayName),
      );
  } else if (scope.clubTeamId) {
    const day = await clubToday(context.organizationId, context.now);
    rows = await database
      .select({
        ...who,
        teamName: clubTeams.name,
        clubTeamId: clubTeams.id,
        jerseyNumber: clubTeamMembers.jerseyNumber,
      })
      .from(clubTeamMembers)
      .innerJoin(clubTeams, eq(clubTeams.id, clubTeamMembers.teamId))
      .innerJoin(people, eq(people.id, clubTeamMembers.personId))
      .where(
        and(
          eq(clubTeams.id, scope.clubTeamId),
          eq(clubTeams.organizationId, context.organizationId),
          eq(clubTeamMembers.role, "player"),
          onTeamOn(day),
        ),
      )
      .orderBy(asc(clubTeamMembers.jerseyNumber), asc(people.displayName));
  } else {
    throw new ClubError("BAD_REQUEST", "Choose a tournament or a team.");
  }
  const seen = new Set<string>();
  return rows.filter((row) => {
    if (seen.has(row.personId)) return false;
    seen.add(row.personId);
    return true;
  });
}

async function invitationsOf(
  organizationId: string,
  personIds: readonly string[],
): Promise<Map<string, Invitation>> {
  if (personIds.length === 0) return new Map();
  const rows = await getDatabase()
    .select()
    .from(clubPlayerInvitations)
    .where(
      and(
        eq(clubPlayerInvitations.organizationId, organizationId),
        inArray(clubPlayerInvitations.personId, [...personIds]),
        ne(clubPlayerInvitations.status, "cancelled"),
      ),
    )
    .orderBy(asc(clubPlayerInvitations.createdAt));
  // An accepted one counts before any other.
  return new Map(
    rows
      .sort(
        (left, right) =>
          Number(left.status === "claimed") -
          Number(right.status === "claimed"),
      )
      .map((row) => [row.personId, row]),
  );
}

function canSend(invitation: Invitation | undefined, now: Date): boolean {
  return (
    invitation !== undefined &&
    invitation.sendCount < SENDS_MAX &&
    (invitation.status === "failed" ||
      (invitation.status === "queued" && invitation.sendCount === 0) ||
      (invitation.status === "sent" &&
        (invitation.lastSentAt?.getTime() ?? 0) + AGAIN_AFTER_MS <=
          now.getTime()))
  );
}

function describePerson(
  person: RosterPerson,
  invitation: Invitation | undefined,
  now: Date,
): ClubInvitationPerson {
  const isIn = person.joined || invitation?.status === "claimed";
  return {
    personId: person.personId,
    displayName: person.displayName,
    teamName: person.teamName,
    jerseyNumber: person.jerseyNumber ?? undefined,
    recipient:
      (invitation?.recipient as "player" | "guardian" | undefined) ??
      (person.isMinor ? "guardian" : "player"),
    recipientName: invitation?.recipientName ?? undefined,
    email: invitation?.email,
    state: isIn
      ? "joined"
      : !invitation
        ? "needs-email"
        : invitation.status === "queued"
          ? invitation.sendCount === 0
            ? "ready"
            : "queued"
          : (invitation.status as "sent" | "failed"),
    onDuna: isIn || Boolean(invitation?.matchedPersonId),
    canSend: !isIn && canSend(invitation, now),
    lastSentAt: invitation?.lastSentAt?.toISOString(),
  };
}

export async function listInvitations(
  context: ClubContext,
  scope: InvitationScope,
): Promise<ClubInvitationList> {
  const database = getDatabase();
  const players = await playersIn(context, scope);
  const [invitations, looks, club, inviter, entry] = await Promise.all([
    invitationsOf(
      context.organizationId,
      players.map((player) => player.personId),
    ),
    clubLooks([context.organizationId]),
    database.query.organizations.findFirst({
      where: eq(organizations.id, context.organizationId),
    }),
    database.query.people.findFirst({
      where: eq(people.id, context.actor.personId),
    }),
    scope.entryId
      ? database.query.clubEntries.findFirst({
          where: and(
            eq(clubEntries.id, scope.entryId),
            eq(clubEntries.organizationId, context.organizationId),
          ),
        })
      : undefined,
  ]);
  if (!club || (scope.entryId && !entry)) {
    throw new ClubError("NOT_FOUND", "This entry was not found.");
  }
  const event = entry
    ? describeEvent(await loadEntryEvent({ sessionId: entry.sessionId }))
    : undefined;
  const people_ = players.map((player) =>
    describePerson(player, invitations.get(player.personId), context.now),
  );
  // The preview is a real one: the first person it would go to.
  const example =
    people_.find((person) => person.canSend) ??
    people_.find((person) => person.state !== "joined") ??
    people_[0];
  return {
    people: people_,
    emailReady: isResendConfigured(),
    preview: invitationEmail({
      recipient: example?.recipient ?? "guardian",
      recipientName: example?.recipientName,
      playerName: example?.displayName ?? "Your player",
      inviterName: inviter?.displayName ?? "Your club",
      clubName: club.name,
      clubLogoUrl: looks.get(club.id)?.logoUrl,
      teamName: example?.teamName,
      event,
      link: canonicalPublicWebUrl("/join/club/preview"),
    }),
  };
}

export async function saveInvitationAddress(
  context: ClubContext,
  input: z.output<typeof clubInvitationAddressInputSchema>,
): Promise<void> {
  const player = (await playersIn(context, input)).find(
    (person) => person.personId === input.personId,
  );
  if (!player) throw new ClubError("NOT_FOUND", "This player was not found.");
  assertRecipient(input.recipient, player.isMinor);
  await getTransactionalDatabase().transaction((transaction) =>
    saveAddresses(transaction, context, input.entryId, [
      {
        personId: input.personId,
        recipient: input.recipient,
        email: input.email,
        recipientName: input.recipientName || undefined,
        clubTeamId: player.clubTeamId ?? undefined,
      },
    ]),
  );
}

/** Everything the email says, read when it leaves. */
async function sendOne(invitation: Invitation, now: Date): Promise<void> {
  const database = getDatabase();
  const [row] = await database
    .select({
      playerName: people.displayName,
      clubName: organizations.name,
      teamName: clubTeams.name,
      sessionId: clubEntries.sessionId,
    })
    .from(clubPlayerInvitations)
    .innerJoin(people, eq(people.id, clubPlayerInvitations.personId))
    .innerJoin(
      organizations,
      eq(organizations.id, clubPlayerInvitations.organizationId),
    )
    .leftJoin(clubTeams, eq(clubTeams.id, clubPlayerInvitations.clubTeamId))
    .leftJoin(
      clubEntries,
      eq(clubEntries.id, clubPlayerInvitations.clubEntryId),
    )
    .where(eq(clubPlayerInvitations.id, invitation.id))
    .limit(1);
  const inviter = await database.query.people.findFirst({
    where: eq(people.id, invitation.invitedByPersonId),
  });
  const looks = await clubLooks([invitation.organizationId]);
  const event = row!.sessionId
    ? describeEvent(await loadEntryEvent({ sessionId: row!.sessionId }))
    : undefined;
  const email = invitationEmail({
    recipient: invitation.recipient as "player" | "guardian",
    recipientName: invitation.recipientName ?? undefined,
    playerName: row!.playerName,
    inviterName: inviter?.displayName ?? row!.clubName,
    clubName: row!.clubName,
    clubLogoUrl: looks.get(invitation.organizationId)?.logoUrl,
    teamName: row!.teamName ?? undefined,
    event,
    link: invitationLink(invitation.token),
  });
  const settle = (set: Partial<Invitation>) =>
    database
      .update(clubPlayerInvitations)
      .set({ ...set, updatedAt: now })
      .where(
        and(
          eq(clubPlayerInvitations.id, invitation.id),
          // Accepted or replaced while the email was on its way: that stays.
          eq(clubPlayerInvitations.status, "queued"),
          eq(clubPlayerInvitations.sendCount, invitation.sendCount),
        ),
      );
  try {
    const result = await sendTransactionalEmail({
      to: invitation.email,
      ...email,
      idempotencyKey: `club-invitation:${invitation.id}:${invitation.sendCount}`,
      organizationId: invitation.organizationId,
    });
    await settle(
      result.sent
        ? {
            status: "sent",
            lastSentAt: now,
            providerMessageId: result.messageId ?? null,
            failureReason: null,
          }
        : {
            status: "failed",
            failureReason: (result.reason ?? "Not delivered.").slice(0, 300),
          },
    );
  } catch (error) {
    log.warn("club-invitation.send-interrupted", {
      invitationId: invitation.id,
      error: error instanceof Error ? error.name : "Error",
    });
    const approvedAt = invitation.expiresAt.getTime() - expiryMs;
    if (now.getTime() - approvedAt > GIVE_UP_MS) {
      await settle({
        status: "failed",
        failureReason: "The email could not be sent. Try again.",
      });
    }
  }
}
const expiryMs = invitationExpiry(new Date(0)).getTime();

/** Takes approved emails nobody is sending, a few at a time. */
async function sendDue(
  now: Date,
  limit: number,
  only?: readonly string[],
): Promise<string[]> {
  const claimed = await getTransactionalDatabase().transaction(
    async (transaction) => {
      const due = await transaction
        .select({ id: clubPlayerInvitations.id })
        .from(clubPlayerInvitations)
        .where(
          and(
            eq(clubPlayerInvitations.status, "queued"),
            // Zero sends: an address on file that nobody said to write to.
            gt(clubPlayerInvitations.sendCount, 0),
            or(
              isNull(clubPlayerInvitations.lastSentAt),
              lt(
                clubPlayerInvitations.lastSentAt,
                new Date(now.getTime() - LEASE_MS),
              ),
            ),
            only ? inArray(clubPlayerInvitations.id, [...only]) : undefined,
          ),
        )
        .orderBy(asc(clubPlayerInvitations.createdAt))
        .limit(limit)
        .for("update", { skipLocked: true });
      if (due.length === 0) return [];
      return transaction
        .update(clubPlayerInvitations)
        .set({ lastSentAt: now })
        .where(
          inArray(
            clubPlayerInvitations.id,
            due.map((row) => row.id),
          ),
        )
        .returning();
    },
  );
  for (let start = 0; start < claimed.length; start += 5) {
    await Promise.all(
      claimed.slice(start, start + 5).map((row) => sendOne(row, now)),
    );
  }
  return claimed.map((row) => row.id);
}

/** Sends what the director approved; the rest of a long list follows. */
export async function sendInvitations(
  context: ClubContext,
  input: InvitationScope & { readonly personIds: readonly string[] },
): Promise<ClubInvitationSendResult> {
  if (!isResendConfigured()) {
    throw new ClubError(
      "PRECONDITION_FAILED",
      "Duna can't send email here yet. Your players' addresses are saved.",
    );
  }
  const { now } = context;
  const players = await playersIn(context, input);
  const wanted = players.filter(
    (player) => !player.joined && input.personIds.includes(player.personId),
  );
  const approved = await getTransactionalDatabase().transaction(
    async (transaction) => {
      if (wanted.length === 0) return [];
      const rows = await transaction
        .select()
        .from(clubPlayerInvitations)
        .where(
          and(
            eq(clubPlayerInvitations.organizationId, context.organizationId),
            inArray(
              clubPlayerInvitations.personId,
              wanted.map((player) => player.personId),
            ),
            ne(clubPlayerInvitations.status, "cancelled"),
          ),
        )
        .for("update");
      const ready = rows.filter((row) => canSend(row, now));
      if (ready.length === 0) return [];
      const updated = await transaction
        .update(clubPlayerInvitations)
        .set({
          status: "queued",
          sendCount: sql`${clubPlayerInvitations.sendCount} + 1`,
          lastSentAt: null,
          failureReason: null,
          invitedByPersonId: context.actor.personId,
          expiresAt: invitationExpiry(now),
          ...(input.entryId ? { clubEntryId: input.entryId } : {}),
          updatedAt: now,
        })
        .where(
          inArray(
            clubPlayerInvitations.id,
            ready.map((row) => row.id),
          ),
        )
        .returning({ id: clubPlayerInvitations.id });
      await audit(transaction, context, {
        action: "club-invitations.sent",
        entityType: input.entryId ? "club-entry" : "club-team",
        entityId: (input.entryId ?? input.clubTeamId)!,
        after: { invitations: updated.length },
        reason: "Invited players and parents to Duna.",
      });
      return updated.map((row) => row.id);
    },
  );
  if (approved.length === 0) return { sent: 0, queued: 0, failed: 0 };
  await sendDue(now, SENT_AT_ONCE, approved);
  const after = await getDatabase()
    .select({ status: clubPlayerInvitations.status })
    .from(clubPlayerInvitations)
    .where(inArray(clubPlayerInvitations.id, approved));
  const count = (status: string) =>
    after.filter((row) => row.status === status).length;
  return {
    sent: count("sent") + count("claimed"),
    queued: count("queued"),
    failed: count("failed"),
  };
}

/** The background sender: every few minutes, whatever is still waiting. */
export async function runClubInvitationQueue(input: {
  readonly now: Date;
  readonly limit?: number;
}): Promise<{ readonly handled: number }> {
  if (!isResendConfigured()) return { handled: 0 };
  return { handled: (await sendDue(input.now, input.limit ?? 100)).length };
}

async function byToken(token: string) {
  const [row] = await getDatabase()
    .select({
      invitation: clubPlayerInvitations,
      player: people,
      club: organizations,
      teamName: clubTeams.name,
      sessionId: clubEntries.sessionId,
    })
    .from(clubPlayerInvitations)
    .innerJoin(people, eq(people.id, clubPlayerInvitations.personId))
    .innerJoin(
      organizations,
      eq(organizations.id, clubPlayerInvitations.organizationId),
    )
    .leftJoin(clubTeams, eq(clubTeams.id, clubPlayerInvitations.clubTeamId))
    .leftJoin(
      clubEntries,
      eq(clubEntries.id, clubPlayerInvitations.clubEntryId),
    )
    .where(eq(clubPlayerInvitations.token, token))
    .limit(1);
  if (!row) {
    throw new ClubError("NOT_FOUND", "This invitation was not found.");
  }
  return row;
}

const statusOf = (invitation: Invitation, now: Date) =>
  invitation.status === "claimed"
    ? ("claimed" as const)
    : invitation.status === "cancelled" || invitation.expiresAt <= now
      ? ("expired" as const)
      : ("open" as const);

export async function invitationPage(
  token: string,
  now: Date,
): Promise<ClubInvitationPage> {
  const row = await byToken(token);
  const [inviter, looks, event] = await Promise.all([
    getDatabase().query.people.findFirst({
      where: eq(people.id, row.invitation.invitedByPersonId),
    }),
    clubLooks([row.club.id]),
    row.sessionId
      ? loadEntryEvent({ sessionId: row.sessionId }).then(describeEvent)
      : undefined,
  ]);
  const status = statusOf(row.invitation, now);
  return {
    status,
    recipient: row.invitation.recipient as "player" | "guardian",
    playerFirstName: firstNameOf(row.player.displayName),
    inviterName: inviter?.displayName ?? row.club.name,
    club: { name: row.club.name, ...looks.get(row.club.id) },
    teamName: row.teamName ?? undefined,
    event,
    consentText:
      row.invitation.recipient === "guardian" && status === "open"
        ? GUARDIAN_CONSENT_DISCLOSURE
        : undefined,
  };
}

/**
 * Accepting. A player's own account takes the club's record over. A parent
 * either names the child they already have on Duna, or takes the club's
 * record on as their child, with the consent every child account needs.
 */
export async function claimInvitation(
  context: PersonContext & { readonly userAgent?: string },
  input: z.output<typeof clubInvitationClaimInputSchema>,
): Promise<ClubInvitationClaimResult> {
  const { now } = context;
  const actorId = context.actor.personId;
  const found = await byToken(input.token);
  const eventSlug = found.sessionId
    ? (
        await getDatabase()
          .select({ slug: sessions.slug })
          .from(sessions)
          .where(eq(sessions.id, found.sessionId))
          .limit(1)
      )[0]?.slug
    : undefined;
  return getTransactionalDatabase().transaction(async (transaction) => {
    const [invitation] = await transaction
      .select()
      .from(clubPlayerInvitations)
      .where(eq(clubPlayerInvitations.id, found.invitation.id))
      .limit(1)
      .for("update");
    const status = statusOf(invitation!, now);
    if (status === "claimed") {
      if (invitation!.claimedByPersonId === actorId) {
        return {
          playerPersonId: invitation!.personId,
          eventSlug,
          guardianReview: false,
        };
      }
      throw new ClubError(
        "CONFLICT",
        "This invitation was already accepted. Ask your club for a new one.",
      );
    }
    if (status === "expired") {
      throw new ClubError(
        "PRECONDITION_FAILED",
        "This invitation is no longer open. Ask your club for a new one.",
      );
    }
    const club = { ...context, organizationId: invitation!.organizationId };
    const [actor] = await transaction
      .select()
      .from(people)
      .where(eq(people.id, actorId))
      .limit(1);
    if (!actor?.workosUserId) {
      throw new ClubError("FORBIDDEN", "Sign in to Duna to accept.");
    }
    let playerPersonId = actorId;
    let guardianReview = false;
    if (invitation!.recipient === "player") {
      await replacePerson(transaction, {
        from: invitation!.personId,
        to: actorId,
        now,
      });
      await linkToClub(transaction, club, [actorId]);
    } else {
      if (actor.isMinor || actor.ageBand !== "adult") {
        throw new ClubError(
          "FORBIDDEN",
          "A parent or guardian accepts this invitation with their own adult account.",
        );
      }
      if (input.childPersonId) {
        const [bond] = await transaction
          .select({ status: guardianships.reviewStatus })
          .from(guardianships)
          .where(
            and(
              eq(guardianships.guardianId, actorId),
              eq(guardianships.minorId, input.childPersonId),
            ),
          )
          .limit(1);
        if (!bond || bond.status === "rejected") {
          throw new ClubError(
            "NOT_FOUND",
            "This child is not on your account.",
          );
        }
        playerPersonId = input.childPersonId;
        await replacePerson(transaction, {
          from: invitation!.personId,
          to: playerPersonId,
          now,
        });
        await linkToClub(transaction, club, [playerPersonId]);
      } else {
        if (!input.child) {
          throw new ClubError(
            "BAD_REQUEST",
            "Add your child's birth date and confirm you are their parent or guardian.",
          );
        }
        playerPersonId = invitation!.personId;
        const ageBand = ageBandForAge(ageOnDate(input.child.birthDate, now));
        if (ageBand === "adult") {
          throw new ClubError(
            "BAD_REQUEST",
            "This player is an adult. Ask the club to send the invitation to them.",
          );
        }
        const [child] = await transaction
          .select()
          .from(people)
          .where(eq(people.id, playerPersonId))
          .limit(1)
          .for("update");
        if (child!.workosUserId || child!.profileClaimStatus !== "unclaimed") {
          throw new ClubError(
            "CONFLICT",
            "This player's record already belongs to a Duna account.",
          );
        }
        await transaction
          .update(people)
          .set({
            birthDate: input.child.birthDate,
            isMinor: true,
            ageBand,
            ageVerifiedAt: now,
            parentalConsentAt: now,
            profileClaimStatus: "claimed",
            updatedAt: now,
          })
          .where(eq(people.id, playerPersonId));
        await transaction.insert(guardianships).values({
          guardianId: actorId,
          minorId: playerPersonId,
          relationship: input.child.relationship,
          verified: false,
          emergencyContact: true,
          canApproveSpending: true,
          reviewStatus: "pending",
          createdAt: now,
        });
        await transaction.insert(guardianConsents).values({
          guardianId: actorId,
          minorId: playerPersonId,
          disclosureVersion: GUARDIAN_CONSENT_DISCLOSURE_VERSION,
          disclosureText: GUARDIAN_CONSENT_DISCLOSURE,
          disclosureTextHash: stableHash({
            version: GUARDIAN_CONSENT_DISCLOSURE_VERSION,
            text: GUARDIAN_CONSENT_DISCLOSURE,
          }),
          granted: input.child.consentConfirmed,
          method: "signed-attestation",
          ipAddress: context.ipAddress,
          userAgent: context.userAgent,
          occurredAt: now,
        });
        guardianReview = true;
      }
      await linkToClub(transaction, club, [actorId], "guardian");
    }
    await transaction
      .update(clubPlayerInvitations)
      .set({
        status: "claimed",
        claimedByPersonId: actorId,
        claimedAt: now,
        updatedAt: now,
      })
      .where(eq(clubPlayerInvitations.id, invitation!.id));
    await audit(transaction, club, {
      action: "club-invitation.claimed",
      entityType: "club-player-invitation",
      entityId: invitation!.id,
      after: { playerPersonId, recipient: invitation!.recipient },
      reason: "Accepted a club's invitation.",
    });
    return { playerPersonId, eventSlug, guardianReview };
  });
}
