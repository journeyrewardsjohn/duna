/**
 * Joining a season (duna.coach and, later, the apps): enter a team, join a
 * team with its code, sign up as an individual, or join the sub list.
 *
 * A paid registration is a catalog order through the club's normal checkout
 * (`startCatalogCheckout` with the season's hidden offer). It is held as
 * `pending-payment` and confirmed when the order is paid (paid.ts), so the
 * payment truth stays with orders and payments. In a demo club the checkout
 * records a simulated payment and confirms at once.
 */
import {
  getDatabase,
  getTransactionalDatabase,
  leagueRegistrations,
  leagueSeasons,
  leagueTeams,
} from "@duna/db";
import { TRPCError } from "@trpc/server";
import { and, eq } from "drizzle-orm";
import {
  CatalogCheckoutError,
  startCatalogCheckout,
} from "../../catalog-checkout";
import { provisionHiddenOffer } from "../../catalog-service";
import type { ApiActor } from "../../context";
import { ensureSeasonOffer } from "./offer";
import {
  badRequest,
  conflict,
  forbidden,
  newJoinCode,
  notFound,
  preconditionFailed,
  registrationWindow,
} from "./shared";
import { loadSeasonGraph, type SeasonRow } from "./store";
import { activePersonIds, divisionIsFull } from "./teams";

export interface JoinInput {
  readonly actor: ApiActor;
  readonly seasonId: string;
  readonly divisionId: string;
  readonly mode: "team" | "join-team" | "individual" | "sub";
  readonly teamName?: string;
  readonly joinCode?: string;
  readonly successUrl: string;
  readonly cancelUrl: string;
  readonly idempotencyKey: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}

export interface JoinResult {
  readonly registrationId: string;
  readonly teamId: string | null;
  readonly joinCode: string | null;
  readonly status:
    "pending-payment" | "confirmed" | "waitlisted" | "cancelled" | "refunded";
  readonly checkout: {
    readonly orderId: string;
    readonly checkoutUrl?: string;
    readonly demoPaymentSimulated: boolean;
  } | null;
}

function isUniqueViolation(error: unknown): boolean {
  const code =
    (error as { code?: string; cause?: { code?: string } })?.code ??
    (error as { cause?: { code?: string } })?.cause?.code;
  return code === "23505";
}

export async function joinSeason(input: JoinInput): Promise<JoinResult> {
  if (input.actor.ageBand !== "adult") {
    forbidden("A parent or guardian signs a junior up for a league.");
  }
  const database = getDatabase();
  const [season] = await database
    .select()
    .from(leagueSeasons)
    .where(eq(leagueSeasons.id, input.seasonId))
    .limit(1);
  if (!season || season.status === "draft") notFound();
  const graph = await loadSeasonGraph(database, season);
  if (!graph.divisions.some((division) => division.id === input.divisionId)) {
    notFound("That division is not in this season.");
  }
  if (activePersonIds(graph).has(input.actor.personId)) {
    conflict("You are already in this season.");
  }
  const { open, waitlistOnly } = registrationWindow(season, input.now);
  if (input.mode === "sub") {
    if (!season.subsAllowed)
      preconditionFailed("This season does not take subs.");
    if (["completed", "cancelled", "playoffs"].includes(season.status)) {
      preconditionFailed("This season is not taking subs.");
    }
  } else if (!open && !waitlistOnly) {
    preconditionFailed("Registration for this season is closed.");
  }

  const priced = season.priceMinor > 0;
  let teamId: string | null = null;
  let joinCode: string | null = null;
  let teamInsert: typeof leagueTeams.$inferInsert | undefined;
  let role: "captain" | "player" | "sub" = "player";
  let status: JoinResult["status"] = "confirmed";
  let amountMinor = 0;

  switch (input.mode) {
    case "team": {
      if (season.format !== "fixed-teams") {
        preconditionFailed("This season forms teams from individual sign-ups.");
      }
      const name = input.teamName?.trim();
      if (!name) badRequest("Name your team.");
      const full = divisionIsFull(graph, input.divisionId, input.now);
      const teamStatus =
        waitlistOnly || full
          ? "waitlisted"
          : priced
            ? "pending-payment"
            : "registered";
      teamId = crypto.randomUUID();
      joinCode = newJoinCode();
      teamInsert = {
        id: teamId,
        seasonId: season.id,
        divisionId: input.divisionId,
        organizationId: season.organizationId,
        name,
        captainPersonId: input.actor.personId,
        status: teamStatus,
        joinCode,
        registeredAt: input.now,
        createdAt: input.now,
        updatedAt: input.now,
      };
      role = "captain";
      amountMinor = priced ? season.priceMinor : 0;
      status =
        teamStatus === "waitlisted"
          ? "waitlisted"
          : priced
            ? "pending-payment"
            : "confirmed";
      break;
    }
    case "join-team": {
      const code = input.joinCode?.trim().toUpperCase();
      const team = graph.teams.find(
        (row) => row.joinCode === code && row.status !== "withdrawn",
      );
      if (!code || !team) notFound("That team code is not in this season.");
      if (team.divisionId !== input.divisionId) {
        badRequest("That team plays in another division.");
      }
      const roster = graph.registrations.filter(
        (row) =>
          row.teamId === team.id &&
          ["pending-payment", "confirmed", "waitlisted"].includes(row.status),
      ).length;
      if (roster >= season.rosterMax) {
        preconditionFailed(`This team is full (${season.rosterMax} players).`);
      }
      teamId = team.id;
      amountMinor =
        priced && season.priceBasis === "player" ? season.priceMinor : 0;
      status =
        team.status === "waitlisted"
          ? "waitlisted"
          : amountMinor > 0
            ? "pending-payment"
            : "confirmed";
      break;
    }
    case "individual": {
      if (season.format !== "individual") {
        preconditionFailed(
          "This season takes whole teams: enter a team or join one.",
        );
      }
      const division = graph.divisions.find(
        (row) => row.id === input.divisionId,
      )!;
      const signedUp = graph.registrations.filter(
        (row) =>
          row.divisionId === division.id &&
          row.role !== "sub" &&
          ["pending-payment", "confirmed"].includes(row.status),
      ).length;
      const full =
        division.maxTeams !== null &&
        signedUp >= division.maxTeams * season.teamSize;
      amountMinor = priced ? season.priceMinor : 0;
      status =
        waitlistOnly || full
          ? "waitlisted"
          : priced
            ? "pending-payment"
            : "confirmed";
      break;
    }
    case "sub":
      role = "sub";
      status = "confirmed";
      break;
  }

  const registrationId = crypto.randomUUID();
  try {
    await getTransactionalDatabase().transaction(async (transaction) => {
      if (teamInsert) await transaction.insert(leagueTeams).values(teamInsert);
      await transaction.insert(leagueRegistrations).values({
        id: registrationId,
        seasonId: season.id,
        divisionId: input.divisionId,
        organizationId: season.organizationId,
        personId: input.actor.personId,
        teamId,
        role,
        status,
        amountMinor,
        createdAt: input.now,
        updatedAt: input.now,
      });
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      conflict(
        teamInsert
          ? "That team name or your place is already taken in this season."
          : "You are already in this season.",
      );
    }
    throw error;
  }

  const checkout =
    status === "pending-payment"
      ? await startRegistrationCheckout({
          season,
          registrationId,
          actor: input.actor,
          successUrl: input.successUrl,
          cancelUrl: input.cancelUrl,
          idempotencyKey: input.idempotencyKey,
          requestId: input.requestId,
          ipAddress: input.ipAddress,
          now: input.now,
        })
      : null;
  const [after] = await database
    .select({ status: leagueRegistrations.status })
    .from(leagueRegistrations)
    .where(eq(leagueRegistrations.id, registrationId));
  return {
    registrationId,
    teamId,
    joinCode,
    status: (after?.status ?? status) as JoinResult["status"],
    checkout,
  };
}

async function startRegistrationCheckout(input: {
  readonly season: SeasonRow;
  readonly registrationId: string;
  readonly actor: ApiActor;
  readonly successUrl: string;
  readonly cancelUrl: string;
  readonly idempotencyKey: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<NonNullable<JoinResult["checkout"]>> {
  const offer = await ensureSeasonOffer(input.season, input.now);
  if (!offer) preconditionFailed("This season is free: nothing to pay.");
  try {
    const canPay = await provisionHiddenOffer({
      organizationId: input.season.organizationId,
      catalogItemId: offer.catalogItemId,
      now: input.now,
    });
    if (!canPay) {
      throw new CatalogCheckoutError(
        "CHECKOUT_UNAVAILABLE",
        "This club can't take card payments yet. Ask the club how to pay.",
      );
    }
    const result = await startCatalogCheckout({
      actor: input.actor,
      catalogItemId: offer.catalogItemId,
      catalogVariantId: offer.catalogVariantId,
      paymentMethod: "card",
      quantity: 1,
      successUrl: input.successUrl,
      cancelUrl: input.cancelUrl,
      idempotencyKey: `league:${input.registrationId}:${input.idempotencyKey}`,
      leagueRegistrationId: input.registrationId,
      requestId: input.requestId,
      ...(input.ipAddress ? { ipAddress: input.ipAddress } : {}),
      now: input.now,
    });
    await getDatabase()
      .update(leagueRegistrations)
      .set({ orderId: result.orderId, updatedAt: input.now })
      .where(eq(leagueRegistrations.id, input.registrationId));
    return {
      orderId: result.orderId,
      ...(result.checkoutUrl ? { checkoutUrl: result.checkoutUrl } : {}),
      demoPaymentSimulated: Boolean(
        (result as { demoPaymentSimulated?: boolean }).demoPaymentSimulated,
      ),
    };
  } catch (error) {
    if (error instanceof CatalogCheckoutError) {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: error.message,
      });
    }
    throw error;
  }
}

/** Pay for a registration that is waiting on payment (e.g. off the waitlist). */
export async function payRegistration(input: {
  readonly actor: ApiActor;
  readonly registrationId: string;
  readonly successUrl: string;
  readonly cancelUrl: string;
  readonly idempotencyKey: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<JoinResult> {
  const database = getDatabase();
  const [row] = await database
    .select({ registration: leagueRegistrations, season: leagueSeasons })
    .from(leagueRegistrations)
    .innerJoin(
      leagueSeasons,
      eq(leagueSeasons.id, leagueRegistrations.seasonId),
    )
    .where(
      and(
        eq(leagueRegistrations.id, input.registrationId),
        eq(leagueRegistrations.personId, input.actor.personId),
      ),
    )
    .limit(1);
  if (!row) notFound("This registration was not found.");
  if (row.registration.status !== "pending-payment") {
    preconditionFailed("This registration has nothing to pay.");
  }
  if (
    !["registration-open", "registration-closed"].includes(row.season.status)
  ) {
    preconditionFailed("Registration for this season is closed.");
  }
  const checkout = await startRegistrationCheckout({
    season: row.season,
    registrationId: row.registration.id,
    actor: input.actor,
    successUrl: input.successUrl,
    cancelUrl: input.cancelUrl,
    idempotencyKey: input.idempotencyKey,
    requestId: input.requestId,
    ipAddress: input.ipAddress,
    now: input.now,
  });
  const [after] = await database
    .select({ status: leagueRegistrations.status })
    .from(leagueRegistrations)
    .where(eq(leagueRegistrations.id, row.registration.id));
  const team = row.registration.teamId
    ? await database.query.leagueTeams.findFirst({
        where: eq(leagueTeams.id, row.registration.teamId),
      })
    : undefined;
  return {
    registrationId: row.registration.id,
    teamId: row.registration.teamId,
    joinCode:
      row.registration.role === "captain" ? (team?.joinCode ?? null) : null,
    status: (after?.status ?? "pending-payment") as JoinResult["status"],
    checkout,
  };
}
