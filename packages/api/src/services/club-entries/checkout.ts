/**
 * A club enters several teams and pays once
 * (docs/product/club-entries.md, model docs/state-machines/tla/ClubEntry.tla).
 *
 * - Every place is held inside one lock on the event, so a club either gets
 *   all the places it asked for or none, and is told how many are left.
 * - One order pays for all of them. The price is worked out again here; a
 *   total other than the one the director saw is refused, never charged.
 * - The director is the buyer, not a player: each registration is marked
 *   `entered_by_club`, and stands without a roster until one is handed in.
 * - Held places go back when the payment page closes, by the same rules as
 *   every other registration.
 */
import { legalDocument } from "@duna/core/legal-documents";
import { MARKETING_SENTENCES } from "@duna/core/marketing-consent";
import {
  appliedFees,
  clubEntries,
  clubEntryTeams,
  clubTeams,
  getDatabase,
  getTransactionalDatabase,
  legalAcceptances,
  orderItems,
  orders,
  orderTaxContexts,
  people,
  registrations,
  sessions,
  teamEntries,
} from "@duna/db";
import {
  calculateOperatorProcessingFee,
  calculateOrganizationCommissionFee,
  type CurrencyCode,
  priceConsumerOrder,
} from "@duna/pricing";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { z } from "zod";
import {
  CheckoutError,
  existingCheckoutResult,
  loadCheckoutEvent,
  loadCheckoutPolicies,
  recordPolicyAcceptances,
  validatePolicyAcceptances,
} from "../../checkout";
import type {
  ClubEntryQuote,
  ClubEntryStartResult,
  clubEntryQuoteInputSchema,
  clubEntryStartInputSchema,
} from "../../contracts/club-entries";
import {
  isDemoOrganization,
  recordSimulatedDemoPayment,
} from "../../demo-workspaces";
import {
  reconcileDivisionSelection,
  teamEntryDeadline,
} from "../../event-operations-service";
import { recordConsent } from "../../forms-service";
import { hasActiveDunaPlusMembership } from "../../membership";
import { resolveOrganizationCommissionPolicy } from "../../organization-billing";
import {
  automaticTaxEnabledInCurrentStripeMode,
  createEventCheckoutSession,
  getStripeClient,
  isStripeConfigured,
} from "../../payments";
import { canonicalPublicWebUrl } from "../../public-web-url";
import {
  MARKETPLACE_TAX_POLICY_VERSION,
  resolveEventTaxCode,
} from "../../tax-policy";
import {
  assertRunsClub,
  audit,
  ClubError,
  type PersonContext,
} from "../club-teams/access";
import { loadEntryRule } from "../live/entry-access";
import { entryTeamName } from "./entered-by-club";
import {
  type EntryEvent,
  entryClosed,
  loadEntryEvent,
  placesLeft,
  placesTaken,
  teamPrice,
} from "./event";

type QuoteInput = z.output<typeof clubEntryQuoteInputSchema>;
type StartInput = z.output<typeof clubEntryStartInputSchema>;

/** Long enough to pay, with the hold outliving the payment page. */
const HOLD_MINUTES = 35;
const PAYMENT_PAGE_MINUTES = 30;

const CLOSED = {
  "not-open": "Registration for this tournament is not open.",
  "registration-closed": "Registration for this tournament has closed.",
  ended: "This tournament is over.",
} as const;

export function assertOpen(event: EntryEvent, now: Date): void {
  const closed = entryClosed(event, now);
  if (closed) throw new ClubError("PRECONDITION_FAILED", CLOSED[closed]);
}

/** The teams per division, in the order the event lists them. */
function countByDivision(event: EntryEvent, teams: QuoteInput["teams"]) {
  const wanted = new Map<string, number>();
  for (const team of teams) {
    wanted.set(team.divisionId, (wanted.get(team.divisionId) ?? 0) + 1);
  }
  const lines = event.divisions.flatMap((division) => {
    const count = wanted.get(division.id);
    return count ? [{ division, teams: count }] : [];
  });
  if (lines.length !== wanted.size) {
    throw new ClubError("NOT_FOUND", "A division is no longer offered.");
  }
  if (new Set(lines.map((line) => line.division.currency)).size > 1) {
    throw new ClubError(
      "BAD_REQUEST",
      "These divisions are priced in different currencies. Enter them separately.",
    );
  }
  return lines;
}

async function priceEntry(
  event: EntryEvent,
  teams: QuoteInput["teams"],
  buyer: { readonly personId: string; readonly now: Date },
) {
  const lines = countByDivision(event, teams);
  const currency = lines[0]!.division.currency as CurrencyCode;
  const priced = priceConsumerOrder({
    currency,
    isDunaPlus: await hasActiveDunaPlusMembership(buyer.personId, buyer.now),
    items: lines.map((line) => ({
      id: line.division.id,
      kind: "registration" as const,
      description: `${event.session.title} · ${line.division.name}`,
      quantity: line.teams,
      unitAmountMinor: teamPrice(line.division),
    })),
  });
  return { lines, currency, priced };
}

export async function quoteClubEntry(
  context: PersonContext,
  input: QuoteInput,
): Promise<ClubEntryQuote> {
  const event = await loadEntryEvent({ sessionId: input.sessionId });
  const { lines, currency, priced } = await priceEntry(event, input.teams, {
    personId: context.actor.personId,
    now: context.now,
  });
  return {
    lines: lines.map((line) => ({
      divisionId: line.division.id,
      divisionName: line.division.name,
      teams: line.teams,
      unitMinor: teamPrice(line.division),
      amountMinor: teamPrice(line.division) * line.teams,
    })),
    subtotalMinor: priced.subtotalMinor,
    feeMinor: priced.fees.reduce((sum, fee) => sum + fee.amountMinor, 0),
    totalMinor: priced.totalMinor,
    currency,
    taxAtPayment:
      priced.totalMinor > 0 &&
      automaticTaxEnabledInCurrentStripeMode(event.host.stripeTaxEnabled),
  };
}

/** Names once per division; each of the club's teams once per event. */
function assertTeamsDistinct(input: StartInput): void {
  const names = new Set<string>();
  const linked = new Set<string>();
  for (const team of input.teams) {
    const name = `${team.divisionId}:${team.name.toLowerCase()}`;
    if (names.has(name)) {
      throw new ClubError(
        "BAD_REQUEST",
        `Two teams in one division are called ${team.name}. Give each its own name.`,
      );
    }
    names.add(name);
    if (team.clubTeamId) {
      if (linked.has(team.clubTeamId)) {
        throw new ClubError("BAD_REQUEST", `${team.name} is listed twice.`);
      }
      linked.add(team.clubTeamId);
    }
  }
}

async function assertClubTeams(input: StartInput): Promise<void> {
  const ids = input.teams.flatMap((team) => team.clubTeamId ?? []);
  if (ids.length === 0) return;
  const own = input.organizationId
    ? await getDatabase()
        .select({ id: clubTeams.id })
        .from(clubTeams)
        .where(
          and(
            eq(clubTeams.organizationId, input.organizationId),
            eq(clubTeams.status, "active"),
            inArray(clubTeams.id, ids),
          ),
        )
    : [];
  if (own.length !== ids.length) {
    throw new ClubError("NOT_FOUND", "One of the teams was not found.");
  }
}

export async function startClubEntry(
  context: PersonContext,
  input: StartInput,
): Promise<ClubEntryStartResult> {
  const { actor, now } = context;
  const database = getDatabase();
  const earlier = await database.query.clubEntries.findFirst({
    where: eq(clubEntries.idempotencyKey, input.idempotencyKey),
  });
  if (earlier) {
    if (earlier.submittedByPersonId !== actor.personId) {
      throw new ClubError("CONFLICT", "This entry was already started.");
    }
    return resumePayment(earlier);
  }
  if (input.organizationId) {
    await assertRunsClub({ ...context, organizationId: input.organizationId });
  }
  assertTeamsDistinct(input);
  await assertClubTeams(input);
  const event = await loadEntryEvent({ sessionId: input.sessionId });
  assertOpen(event, now);
  const policies = await loadCheckoutPolicies(event.session.id);
  const accepted = validatePolicyAcceptances({
    policies,
    acceptedPolicyIds: input.acceptedPolicyIds,
    readPolicyIds: input.readPolicyIds,
  });
  const terms = legalDocument("terms");
  if (input.acceptedTermsVersion !== terms.version) {
    throw new ClubError(
      "CONFLICT",
      "Duna's terms changed while you were here. Reload the page and read them again.",
    );
  }
  const { lines, currency, priced } = await priceEntry(event, input.teams, {
    personId: actor.personId,
    now,
  });
  if (priced.totalMinor !== input.expectedTotalMinor) {
    throw new ClubError(
      "CONFLICT",
      "The price changed while you were here. Check the new total and try again.",
    );
  }
  for (const line of lines) {
    const rule = await loadEntryRule(event.session.id, line.division.id);
    if (rule.access === "members_only") {
      throw new ClubError(
        "PRECONDITION_FAILED",
        `${line.division.name} is for members of ${event.host.name}.`,
      );
    }
  }
  const demoClub =
    priced.totalMinor > 0 && (await isDemoOrganization(event.host.id));
  const charges = priced.totalMinor > 0 && !demoClub;
  if (
    charges &&
    (!event.host.stripeAccountId || !event.host.stripeChargesEnabled)
  ) {
    throw new ClubError(
      "PRECONDITION_FAILED",
      `${event.host.name} can't take payments yet. Ask them when registration opens.`,
    );
  }
  if (charges && !isStripeConfigured()) {
    throw new ClubError(
      "PRECONDITION_FAILED",
      "Payments are not configured yet.",
    );
  }

  const entryId = crypto.randomUUID();
  const orderId = crypto.randomUUID();
  const feeTotalMinor = priced.fees.reduce(
    (sum, fee) => sum + fee.amountMinor,
    0,
  );
  const processingFee = calculateOperatorProcessingFee({
    amountMinor: priced.subtotalMinor,
    currency,
    method: "online-card",
  });
  const commissionPolicy = resolveOrganizationCommissionPolicy(event.host);
  const commissionFee = calculateOrganizationCommissionFee({
    amountMinor: priced.subtotalMinor,
    currency,
    rateBps: commissionPolicy.rateBps,
    organizationId: event.host.id,
    plan: commissionPolicy.effectivePlan,
    source: commissionPolicy.source,
  });
  const checkoutExpiresAt = new Date(
    now.getTime() + PAYMENT_PAGE_MINUTES * 60_000,
  );
  const holdExpiresAt = new Date(now.getTime() + HOLD_MINUTES * 60_000);
  const taxCode = resolveEventTaxCode({
    spectatorTicket: false,
    eventKind: "tournament",
  });
  const claimExpiresAt = teamEntryDeadline({
    registrationSettings: event.closesAt
      ? { registrationClosesAt: event.closesAt.toISOString() }
      : null,
    startsAt: event.session.startsAt,
  });
  // Where the event is played decides the tax.
  const taxLocation = charges
    ? (await loadCheckoutEvent(event.session.id)).taxLocation
    : undefined;

  await getTransactionalDatabase().transaction(async (transaction) => {
    const [locked] = await transaction
      .select()
      .from(sessions)
      .where(eq(sessions.id, event.session.id))
      .limit(1)
      .for("update");
    assertOpen({ ...event, session: locked! }, now);
    const taken = await placesTaken(event.session.id, now, transaction);
    let total = taken.total;
    for (const line of lines) {
      const left = placesLeft({ ...event, session: locked! }, line.division, {
        byDivision: taken.byDivision,
        total,
      });
      if (left < line.teams) {
        throw new ClubError(
          "CONFLICT",
          left === 0
            ? `${line.division.name} is full.`
            : `${line.division.name} has ${left} ${left === 1 ? "place" : "places"} left.`,
        );
      }
      total += line.teams;
    }
    const linked = input.teams.flatMap((team) => team.clubTeamId ?? []);
    if (linked.length) {
      const [again] = await transaction
        .select({ name: clubEntryTeams.name })
        .from(clubEntryTeams)
        .innerJoin(
          registrations,
          eq(registrations.id, clubEntryTeams.registrationId),
        )
        .where(
          and(
            eq(registrations.sessionId, event.session.id),
            inArray(clubEntryTeams.clubTeamId, linked),
            sql`(${registrations.status} IN ('confirmed', 'checked-in', 'waitlisted')
              OR (${registrations.status} = 'pending' AND ${registrations.holdExpiresAt} > ${now.toISOString()}::timestamptz))`,
          ),
        )
        .limit(1);
      if (again) {
        throw new ClubError("CONFLICT", `${again.name} is already entered.`);
      }
    }
    await transaction.insert(orders).values({
      id: orderId,
      organizationId: event.host.id,
      buyerPersonId: actor.personId,
      status: charges || demoClub ? "pending" : "paid",
      currency,
      subtotalMinor: priced.subtotalMinor,
      feeTotalMinor,
      taxTotalMinor: 0,
      totalMinor: priced.totalMinor,
      idempotencyKey: `club-entry:${input.idempotencyKey}`,
      checkoutIpAddress: context.ipAddress,
      checkoutSurface: "hosted",
      expiresAt: charges ? checkoutExpiresAt : null,
      createdAt: now,
      updatedAt: now,
    });
    const items = lines.map((line) => ({
      id: crypto.randomUUID(),
      orderId,
      kind: "registration" as const,
      referenceId: line.division.id,
      description: `${event.session.title} · ${line.division.name}`,
      quantity: line.teams,
      unitAmountMinor: teamPrice(line.division),
      totalAmountMinor: teamPrice(line.division) * line.teams,
    }));
    await transaction.insert(orderItems).values(items);
    if (charges) {
      await transaction.insert(orderTaxContexts).values({
        orderId,
        organizationId: event.host.id,
        venueId: taxLocation?.venueId,
        source: taxLocation ? "venue" : "organization",
        addressSnapshot: taxLocation ?? {
          line1: event.host.addressLine1 ?? undefined,
          line2: event.host.addressLine2 ?? undefined,
          city: event.host.locality ?? undefined,
          region: event.host.administrativeArea ?? undefined,
          postalCode: event.host.postalCode ?? undefined,
          country: event.host.countryCode,
        },
        itemTaxCodes: items.map((item) => ({
          orderItemId: item.id,
          stripeTaxCode: taxCode,
        })),
        policyVersion: MARKETPLACE_TAX_POLICY_VERSION,
        currency,
      });
      const fees = [...priced.fees, processingFee, commissionFee].filter(
        (fee) => fee.amountMinor > 0,
      );
      if (fees.length) {
        await transaction.insert(appliedFees).values(
          fees.map((fee) => ({
            orderId,
            ruleId: fee.id,
            payer: fee.payer,
            amountMinor: fee.amountMinor,
            currency: fee.currency,
            ruleInputs: fee.ruleInputs,
          })),
        );
      }
    }
    await transaction.insert(clubEntries).values({
      id: entryId,
      sessionId: event.session.id,
      hostOrganizationId: event.host.id,
      organizationId: input.organizationId ?? null,
      clubName: input.clubName,
      clubWebsite: input.clubWebsite || null,
      submittedByPersonId: actor.personId,
      orderId,
      totalMinor: priced.totalMinor,
      currency,
      idempotencyKey: input.idempotencyKey,
      createdAt: now,
      updatedAt: now,
    });
    const places = input.teams.map((team, index) => ({
      ...team,
      registrationId: crypto.randomUUID(),
      division: lines.find((line) => line.division.id === team.divisionId)!
        .division,
      // Places are ranked first come, first served: keep the listed order.
      createdAt: new Date(now.getTime() + index),
    }));
    await transaction.insert(registrations).values(
      places.map((place) => ({
        id: place.registrationId,
        sessionId: event.session.id,
        divisionId: place.divisionId,
        personId: actor.personId,
        status: charges ? ("pending" as const) : ("confirmed" as const),
        eligibilityDecision: {
          status: "eligible",
          reasons: [],
          ruleVersion: 0,
          source: "club-entry",
        },
        orderId,
        enteredByClub: true,
        holdExpiresAt: charges ? holdExpiresAt : null,
        createdAt: place.createdAt,
        updatedAt: now,
      })),
    );
    await transaction.insert(teamEntries).values(
      places.map((place) => ({
        registrationId: place.registrationId,
        // The director, until the roster names the captain.
        payingPersonId: actor.personId,
        expectedTeamSize: place.division.teamSize,
        paymentMode: "team",
        roster: [],
        teamName: entryTeamName(input.clubName, place.name),
        status: "ready",
        claimToken: crypto.randomUUID(),
        claimExpiresAt,
        claimedAt: now,
        createdAt: place.createdAt,
        updatedAt: now,
      })),
    );
    await transaction.insert(clubEntryTeams).values(
      places.map((place) => ({
        clubEntryId: entryId,
        divisionId: place.divisionId,
        registrationId: place.registrationId,
        clubTeamId: place.clubTeamId ?? null,
        name: place.name,
        amountMinor: teamPrice(place.division),
        createdAt: place.createdAt,
        updatedAt: now,
      })),
    );
    await transaction.insert(legalAcceptances).values({
      personId: actor.personId,
      documentKey: terms.key,
      documentVersion: terms.version,
      surface: "web-checkout",
      evidence: {
        termsUrl: canonicalPublicWebUrl(terms.path),
        privacyUrl: canonicalPublicWebUrl(legalDocument("privacy").path),
      },
      requestId: context.requestId.slice(0, 64),
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
      acceptedAt: now,
      createdAt: now,
    });
    await audit(
      transaction,
      { ...context, organizationId: event.host.id },
      {
        action: "club-entry.started",
        entityType: "club-entry",
        entityId: entryId,
        after: {
          teams: input.teams.length,
          totalMinor: priced.totalMinor,
          currency,
        },
        reason: charges
          ? "A club's places are held while it pays."
          : "A club entered its teams.",
      },
    );
  });
  await recordPolicyAcceptances({
    policies: accepted,
    readPolicyIds: input.readPolicyIds,
    actor,
    subjectPersonId: actor.personId,
    sessionId: event.session.id,
    orderId,
    idempotencyKey: input.idempotencyKey,
    requestId: context.requestId,
    ipAddress: context.ipAddress,
    now,
  });
  // Only a yes is kept: a box left alone changes nothing they chose before.
  if (input.marketingEmail) {
    await recordConsent({
      actor,
      scope: "marketing-email",
      granted: true,
      disclosureText: MARKETING_SENTENCES["marketing-email"],
      requestId: context.requestId,
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
      now,
    });
  }

  if (!charges) {
    if (demoClub) {
      await recordSimulatedDemoPayment({
        organizationId: event.host.id,
        buyerPersonId: actor.personId,
        currency,
        subtotalMinor: priced.subtotalMinor,
        feeTotalMinor,
        totalMinor: priced.totalMinor,
        idempotencyKey: `club-entry:${input.idempotencyKey}`,
        existingOrderId: orderId,
        now,
      });
    }
    for (const line of lines) {
      await reconcileDivisionSelection({
        actor: { ...actor, organizationId: event.host.id },
        divisionId: line.division.id,
        requestId: `${context.requestId}:${line.division.id}`,
        ipAddress: context.ipAddress,
        now,
      });
    }
    return { entryId, ...(demoClub ? { demoPaymentSimulated: true } : {}) };
  }

  const [buyer] = await database
    .select({ email: people.email })
    .from(people)
    .where(eq(people.id, actor.personId))
    .limit(1);
  try {
    const page = `${new URL(input.origin).origin}/club-entries/${entryId}`;
    const checkout = await createEventCheckoutSession({
      orderId,
      personId: actor.personId,
      customerEmail: buyer?.email ?? undefined,
      eventId: event.session.id,
      eventTitle: `${event.session.title} · ${input.teams.length} ${input.teams.length === 1 ? "team" : "teams"}`,
      amountMinor: priced.totalMinor,
      currency,
      applicationFeeMinor: Math.min(
        priced.totalMinor,
        feeTotalMinor + processingFee.amountMinor + commissionFee.amountMinor,
      ),
      organizationCommissionMinor: commissionFee.amountMinor,
      organizationCommissionRateBps: commissionPolicy.rateBps,
      connectedAccountId: event.host.stripeAccountId!,
      automaticTaxEnabled: automaticTaxEnabledInCurrentStripeMode(
        event.host.stripeTaxEnabled,
      ),
      stripeTaxCode: taxCode,
      successUrl: `${page}?paid=1`,
      cancelUrl: page,
      expiresAt: checkoutExpiresAt,
      idempotencyKey: `club-entry:${input.idempotencyKey}`,
    });
    if (!checkout.url) {
      throw new CheckoutError(
        "CHECKOUT_UNAVAILABLE",
        "The payment page could not be opened. Try again.",
      );
    }
    await database
      .update(orders)
      .set({
        stripeCheckoutSessionId: checkout.id,
        expiresAt: new Date(checkout.expiresAt),
        updatedAt: now,
      })
      .where(eq(orders.id, orderId));
    return { entryId, checkoutUrl: checkout.url };
  } catch (error) {
    await releasePlaces(orderId, now);
    throw error;
  }
}

/** Gives back every place an unpaid order holds. */
async function releasePlaces(orderId: string, now: Date): Promise<boolean> {
  return getTransactionalDatabase().transaction(async (transaction) => {
    const cancelled = await transaction
      .update(orders)
      .set({ status: "cancelled", updatedAt: now })
      .where(and(eq(orders.id, orderId), eq(orders.status, "pending")))
      .returning({ id: orders.id });
    if (cancelled.length === 0) return false;
    await transaction
      .update(registrations)
      .set({ status: "cancelled", updatedAt: now })
      .where(
        and(
          eq(registrations.orderId, orderId),
          eq(registrations.status, "pending"),
        ),
      );
    return true;
  });
}

async function resumePayment(
  entry: typeof clubEntries.$inferSelect,
): Promise<ClubEntryStartResult> {
  if (!entry.orderId) return { entryId: entry.id };
  const order = await getDatabase().query.orders.findFirst({
    where: eq(orders.id, entry.orderId),
  });
  if (order?.status !== "pending") return { entryId: entry.id };
  const resumed = await existingCheckoutResult({
    orderId: entry.orderId,
    paymentSurface: "hosted",
  });
  return { entryId: entry.id, checkoutUrl: resumed?.checkoutUrl };
}

async function submittedEntry(context: PersonContext, entryId: string) {
  const entry = await getDatabase().query.clubEntries.findFirst({
    where: and(
      eq(clubEntries.id, entryId),
      eq(clubEntries.submittedByPersonId, context.actor.personId),
    ),
  });
  if (!entry) throw new ClubError("NOT_FOUND", "This entry was not found.");
  return entry;
}

/** Back to the payment page while the places are held. */
export async function payClubEntry(
  context: PersonContext,
  entryId: string,
): Promise<ClubEntryStartResult> {
  const result = await resumePayment(await submittedEntry(context, entryId));
  if (!result.checkoutUrl) {
    throw new ClubError(
      "CONFLICT",
      "This payment page is closed. Enter your teams again to hold places.",
    );
  }
  return result;
}

/**
 * The director changes their mind before paying. The payment page is closed
 * first: if it was just paid, the entry stands.
 */
export async function cancelClubEntry(
  context: PersonContext,
  entryId: string,
): Promise<void> {
  const entry = await submittedEntry(context, entryId);
  const order = entry.orderId
    ? await getDatabase().query.orders.findFirst({
        where: eq(orders.id, entry.orderId),
      })
    : undefined;
  if (order?.status === "cancelled") return;
  if (!order || order.status !== "pending") {
    throw new ClubError(
      "CONFLICT",
      "This entry is paid. Ask the tournament's host to withdraw a team.",
    );
  }
  if (order.stripeCheckoutSessionId && isStripeConfigured()) {
    const stripe = getStripeClient();
    const page = await stripe.checkout.sessions.retrieve(
      order.stripeCheckoutSessionId,
    );
    if (page.status === "complete") {
      throw new ClubError("CONFLICT", "Your payment just went through.");
    }
    if (page.status === "open") {
      await stripe.checkout.sessions.expire(page.id);
    }
  }
  await releasePlaces(order.id, context.now);
}
