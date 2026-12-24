/**
 * Reading a club's entries: by the director who sent it, anyone who runs the
 * club it was linked to, and the club that hosts the event. Read from the
 * primary: people look right after they paid.
 */
import {
  clubEntries,
  clubEntryPlayers,
  clubEntryTeams,
  clubPlayerInvitations,
  clubTeamMembers,
  clubTeams,
  getDatabase,
  orders,
  organizations,
  organizationThemes,
  people,
  registrations,
  divisions,
} from "@duna/db";
import { and, asc, count, desc, eq, inArray, or, type SQL } from "drizzle-orm";
import type {
  ClubEntry,
  ClubEntryHostList,
  ClubEntryMyClubs,
  ClubEntryOptions,
} from "../../contracts/club-entries";
import { loadCheckoutPolicies } from "../../checkout";
import { isDemoOrganization } from "../../demo-workspaces";
import { isStripeConfigured } from "../../payments";
import {
  ClubError,
  clubsRunBy,
  clubToday,
  type PersonContext,
} from "../club-teams/access";
import { onTeamOn } from "../club-teams/teams";
import {
  describeDivisions,
  describeEvent,
  entryClosed,
  loadEntryEvent,
} from "./event";
import { isPaidOrder, placeStatus } from "./place";

export async function clubEntryOptions(
  slug: string,
  now: Date,
): Promise<ClubEntryOptions> {
  const event = await loadEntryEvent({ slug });
  const [offered, policies] = await Promise.all([
    describeDivisions(event, now),
    loadCheckoutPolicies(event.session.id),
  ]);
  const chargeable =
    offered.every((division) => division.teamPriceMinor === 0) ||
    (await isDemoOrganization(event.host.id)) ||
    (isStripeConfigured() &&
      Boolean(event.host.stripeAccountId) &&
      event.host.stripeChargesEnabled);
  return {
    event: describeEvent(event),
    divisions: offered,
    policies: policies.map(
      ({ id, title, markdown, required, requireFullScroll }) => ({
        id,
        title,
        markdown,
        required,
        requireFullScroll,
      }),
    ),
    closed: entryClosed(event, now) ?? (chargeable ? undefined : "no-payments"),
  };
}

/** The logo and colour a club goes by. */
export async function clubLooks(organizationIds: readonly string[]) {
  if (organizationIds.length === 0) {
    return new Map<string, { logoUrl?: string; primaryColor?: string }>();
  }
  const rows = await getDatabase()
    .select({
      organizationId: organizationThemes.organizationId,
      logoUrl: organizationThemes.logoUrl,
      palette: organizationThemes.palette,
    })
    .from(organizationThemes)
    .where(inArray(organizationThemes.organizationId, [...organizationIds]));
  return new Map(
    rows.map((row) => [
      row.organizationId,
      {
        logoUrl: row.logoUrl ?? undefined,
        primaryColor: row.palette?.primary,
      },
    ]),
  );
}

export async function myClubs(
  context: PersonContext,
): Promise<ClubEntryMyClubs> {
  const clubs = await clubsRunBy(context.actor.personId);
  const looks = await clubLooks(clubs.map((club) => club.id));
  return {
    clubs: await Promise.all(
      clubs.map(async (club) => {
        const day = await clubToday(club.id, context.now);
        const teams = await getDatabase()
          .select({
            id: clubTeams.id,
            name: clubTeams.name,
            ageLimit: clubTeams.ageLimit,
            gender: clubTeams.gender,
            players: count(clubTeamMembers.id),
          })
          .from(clubTeams)
          .leftJoin(
            clubTeamMembers,
            and(
              eq(clubTeamMembers.teamId, clubTeams.id),
              eq(clubTeamMembers.role, "player"),
              onTeamOn(day),
            ),
          )
          .where(
            and(
              eq(clubTeams.organizationId, club.id),
              eq(clubTeams.status, "active"),
            ),
          )
          .groupBy(clubTeams.id)
          .orderBy(desc(clubTeams.ageLimit), asc(clubTeams.name));
        return {
          id: club.id,
          name: club.name,
          slug: club.slug,
          logoUrl: looks.get(club.id)?.logoUrl,
          teams: teams.map((team) => ({
            ...team,
            ageLimit: team.ageLimit ?? undefined,
            gender:
              (team.gender as ClubEntryMyClubs["clubs"][number]["teams"][number]["gender"]) ??
              undefined,
          })),
        };
      }),
    ),
  };
}

function paymentState(
  order: { readonly status: string; readonly totalMinor: number } | null,
  held: boolean,
): ClubEntry["payment"] {
  if (!order || (order.totalMinor === 0 && order.status === "paid")) {
    return "nothing-due";
  }
  if (order.status === "refunded") return "refunded";
  if (isPaidOrder(order.status)) return "paid";
  return order.status === "pending" && held ? "waiting" : "released";
}

/** Entries as the people behind them see them, latest first. */
export async function readEntries(
  where: SQL | undefined,
  now: Date,
): Promise<
  (ClubEntry & {
    readonly submittedByPersonId: string;
    readonly hostOrganizationId: string;
  })[]
> {
  const database = getDatabase();
  const entries = await database
    .select({ entry: clubEntries, order: orders, club: organizations })
    .from(clubEntries)
    .leftJoin(orders, eq(orders.id, clubEntries.orderId))
    .leftJoin(organizations, eq(organizations.id, clubEntries.organizationId))
    .where(where)
    .orderBy(desc(clubEntries.createdAt))
    .limit(200);
  if (entries.length === 0) return [];
  const entryIds = entries.map((row) => row.entry.id);
  const [places, players, invitations, looks, events] = await Promise.all([
    database
      .select({
        place: clubEntryTeams,
        divisionName: divisions.name,
        status: registrations.status,
        holdExpiresAt: registrations.holdExpiresAt,
      })
      .from(clubEntryTeams)
      .innerJoin(
        registrations,
        eq(registrations.id, clubEntryTeams.registrationId),
      )
      .innerJoin(divisions, eq(divisions.id, clubEntryTeams.divisionId))
      .where(inArray(clubEntryTeams.clubEntryId, entryIds))
      .orderBy(asc(clubEntryTeams.createdAt)),
    database
      .select({
        clubEntryId: clubEntryTeams.clubEntryId,
        player: clubEntryPlayers,
        displayName: people.displayName,
        workosUserId: people.workosUserId,
        claim: people.profileClaimStatus,
      })
      .from(clubEntryPlayers)
      .innerJoin(
        clubEntryTeams,
        eq(clubEntryTeams.id, clubEntryPlayers.entryTeamId),
      )
      .innerJoin(people, eq(people.id, clubEntryPlayers.personId))
      .where(inArray(clubEntryTeams.clubEntryId, entryIds))
      .orderBy(asc(clubEntryPlayers.jerseyNumber), asc(people.displayName)),
    database
      .select({
        clubEntryId: clubPlayerInvitations.clubEntryId,
        personId: clubPlayerInvitations.personId,
        status: clubPlayerInvitations.status,
        sendCount: clubPlayerInvitations.sendCount,
      })
      .from(clubPlayerInvitations)
      .where(inArray(clubPlayerInvitations.clubEntryId, entryIds)),
    clubLooks(entries.flatMap((row) => row.club?.id ?? [])),
    Promise.all(
      [...new Set(entries.map((row) => row.entry.sessionId))].map(
        async (sessionId) =>
          [
            sessionId,
            describeEvent(await loadEntryEvent({ sessionId })),
          ] as const,
      ),
    ).then((pairs) => new Map(pairs)),
  ]);
  return entries.map(({ entry, order, club }) => {
    const paid = order !== null && isPaidOrder(order.status);
    const own = places.filter((row) => row.place.clubEntryId === entry.id);
    const holds = own.flatMap((row) =>
      row.status === "pending" && row.holdExpiresAt && row.holdExpiresAt > now
        ? [row.holdExpiresAt]
        : [],
    );
    const payment = paymentState(order, holds.length > 0);
    const roster = players.filter((row) => row.clubEntryId === entry.id);
    const sent = invitations.filter((row) => row.clubEntryId === entry.id);
    const isJoined = (row: (typeof roster)[number]) =>
      row.workosUserId !== null || row.claim === "claimed";
    const waiting = roster.filter(
      (row) =>
        !isJoined(row) &&
        !sent.some(
          (invitation) =>
            invitation.personId === row.player.personId &&
            invitation.status === "claimed",
        ),
    );
    const reached = (personId: string, wasSent: boolean) =>
      sent.some(
        (invitation) =>
          invitation.personId === personId &&
          invitation.status !== "cancelled" &&
          invitation.sendCount > 0 === wasSent,
      );
    return {
      id: entry.id,
      submittedByPersonId: entry.submittedByPersonId,
      hostOrganizationId: entry.hostOrganizationId,
      event: events.get(entry.sessionId)!,
      clubName: entry.clubName,
      clubWebsite: entry.clubWebsite ?? undefined,
      club: club
        ? {
            id: club.id,
            name: club.name,
            slug: club.slug,
            ...looks.get(club.id),
          }
        : undefined,
      payment,
      holdExpiresAt:
        payment === "waiting" ? holds[0]?.toISOString() : undefined,
      totalMinor: order?.totalMinor ?? entry.totalMinor,
      currency: entry.currency,
      teams: own.map((row) => ({
        id: row.place.id,
        name: row.place.name,
        divisionId: row.place.divisionId,
        divisionName: row.divisionName,
        amountMinor: row.place.amountMinor,
        status: placeStatus({
          status: row.status,
          holdExpiresAt: row.holdExpiresAt,
          withdrawnAt: row.place.withdrawnAt,
          paid,
          now,
        }),
        clubTeamId: row.place.clubTeamId ?? undefined,
        rosterSubmittedAt: row.place.rosterSubmittedAt?.toISOString(),
        players: roster
          .filter((player) => player.player.entryTeamId === row.place.id)
          .map((player) => ({
            personId: player.player.personId,
            displayName: player.displayName,
            jerseyNumber: player.player.jerseyNumber ?? undefined,
            position: player.player.position ?? undefined,
            isCaptain: player.player.isCaptain,
            onDuna: isJoined(player),
          })),
      })),
      invitations: {
        joined: roster.length - waiting.length,
        sent: waiting.filter((row) => reached(row.player.personId, true))
          .length,
        ready: waiting.filter(
          (row) =>
            !reached(row.player.personId, true) &&
            reached(row.player.personId, false),
        ).length,
        needEmail: waiting.filter(
          (row) =>
            !reached(row.player.personId, true) &&
            !reached(row.player.personId, false),
        ).length,
      },
    };
  });
}

export async function getClubEntry(
  context: PersonContext,
  entryId: string,
): Promise<ClubEntry> {
  const [entry] = await readEntries(eq(clubEntries.id, entryId), context.now);
  if (entry) {
    const { submittedByPersonId, hostOrganizationId: _host, ...rest } = entry;
    if (submittedByPersonId === context.actor.personId) return rest;
    const clubs = await clubsRunBy(context.actor.personId);
    if (rest.club && clubs.some((club) => club.id === rest.club!.id)) {
      return rest;
    }
  }
  throw new ClubError("NOT_FOUND", "This entry was not found.");
}

export async function myEntries(
  context: PersonContext,
): Promise<{ entries: ClubEntry[] }> {
  const clubs = await clubsRunBy(context.actor.personId);
  const entries = await readEntries(
    or(
      eq(clubEntries.submittedByPersonId, context.actor.personId),
      clubs.length
        ? inArray(
            clubEntries.organizationId,
            clubs.map((club) => club.id),
          )
        : undefined,
    ),
    context.now,
  );
  return {
    entries: entries.map(
      ({ submittedByPersonId: _by, hostOrganizationId: _host, ...rest }) =>
        rest,
    ),
  };
}

/** Every club's entry for one event of this club. */
export async function hostEntries(
  hostOrganizationId: string,
  sessionId: string,
  now: Date,
): Promise<ClubEntryHostList> {
  const entries = (
    await readEntries(
      and(
        eq(clubEntries.hostOrganizationId, hostOrganizationId),
        eq(clubEntries.sessionId, sessionId),
      ),
      now,
    )
  ).filter((entry) => entry.payment !== "released");
  const senders = entries.length
    ? await getDatabase()
        .select({
          id: people.id,
          displayName: people.displayName,
          email: people.email,
        })
        .from(people)
        .where(
          inArray(
            people.id,
            entries.map((entry) => entry.submittedByPersonId),
          ),
        )
    : [];
  return {
    entries: entries.map(
      ({ submittedByPersonId, hostOrganizationId: _host, ...rest }) => {
        const sender = senders.find((row) => row.id === submittedByPersonId);
        return {
          ...rest,
          submittedBy: {
            displayName: sender?.displayName ?? "Club director",
            email: sender?.email ?? undefined,
          },
        };
      },
    ),
  };
}
