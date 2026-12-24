import {
  appliedFees,
  auditLog,
  calendarBusyBlocks,
  calendarConnections,
  catalogBookingAttendees,
  catalogEntitlements,
  catalogFulfillments,
  catalogItems,
  catalogItemVersions,
  catalogPrices,
  catalogSessionOccurrences,
  catalogVariants,
  getDatabase,
  guardianships,
  inventoryMovements,
  inventoryReservations,
  inventoryStockItems,
  ledgerEntries,
  ledgerJournals,
  membershipTiers,
  memberships,
  membershipPolicyAcceptances,
  orderItems,
  orders,
  orderTaxContexts,
  payments,
  organizationCreditGrants,
  organizationParticipants,
  organizationWallets,
  organizations,
  people,
  trainingDrillLicenses,
  venues,
} from "@duna/db";
import {
  allocateOrganizationCredits,
  assertBalancedJournal,
  bookingParticipant,
  catalogAttendeeNamePolicy,
  creditTierForHeadcount,
  filledAttendees,
  membershipEntitlementMultiplier,
  membershipSubscriptionDisclosure,
  membershipSubscriptionPolicy,
  creditTiersFromPriceTiers,
  reservedCreditsPerPlayer,
  type AttendeeInput,
  type ParticipationRules,
  validateMembershipSubscriptionPolicy,
  type LedgerPosting,
  type PaymentCharge,
} from "@duna/core";
import {
  quoteCheckoutFees,
  type CurrencyCode,
  type OrderItemKind,
} from "@duna/pricing";
import { and, desc, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import {
  isDemoOrganization,
  isDemoOrganizationRow,
  recordSimulatedDemoPayment,
} from "./demo-workspaces";
import { stableHash } from "./canonical";
import { recordCheckoutFeeQuote } from "./services/fees/quote";
import { evaluateCatalogSessionParticipation } from "./catalog-participation";
import { bookingParticipationSnapshot } from "./catalog-participation-rules";
import {
  decisionRule,
  effectiveLockAt,
  ensureCatalogDecision,
  type ParticipationDecisionRow,
} from "./services/participation/catalog";
import {
  AlreadyBookedError,
  afterCatalogBookingConfirmed,
  assertNotAlreadyBooked,
  claimOccurrencePlace,
  isDuplicateBookingViolation,
} from "./services/participation/engine";
import {
  AttendeeError,
  resolveAttendees,
  type Attendee,
} from "./services/attendees";
import {
  ensureLedgerAccount,
  issueOrganizationCredits,
  refundOrganizationOrder,
} from "./catalog-service";
import type { ApiActor } from "./context";
import { isFeatureEnabled } from "./feature-flag-evaluator";
import { hasActiveDunaPlusMembership } from "./membership";
import {
  createInstallmentPaymentSchedule,
  loadCustomerPaymentSchedule,
} from "./payment-schedules";
import { resolveOrganizationCommissionPolicy } from "./organization-billing";
import {
  BillingAddressRequiredError,
  calculateNativePaymentTax,
  captureAuthorizedPaymentIntent,
  createCatalogCheckoutSession,
  createCatalogNativePayment,
  createMobilePaymentCustomerSession,
  automaticTaxEnabledInCurrentStripeMode,
  ensureCustomerTaxLocation,
  getOrCreatePlayerStripeCustomer,
  getStripePublishableKey,
  stripePriceTaxBehavior,
  voidUnpaidPaymentIntent,
  type NativeBillingAddress,
  type NativeTaxCalculation,
} from "./payments";
import {
  createPromoCheckoutCoupon,
  quotePromoCode,
  redeemPromoCodeForOrder,
  releasePromoCodeForOrder,
  reservePromoRedemption,
} from "./promo-codes";
import { queueVirtualSessionDelivery } from "./virtual-session-service";
import {
  generateBookableSessionOccurrences,
  parseSessionDeliveryConfiguration,
  type SessionCoachAvailability,
  type SessionDeliveryConfiguration,
} from "./session-delivery";
import { lessonCoaches, loadCoachingStaff } from "./coaching-staff";
import { loadBookingAvailability } from "./services/team-availability";
import {
  MARKETPLACE_TAX_POLICY_VERSION,
  STRIPE_TAX_CODES,
  resolveCatalogTaxCode,
} from "./tax-policy";
import { confirmPaidLeagueRegistration } from "./services/leagues/paid";
import { confirmPaidTryoutRegistration } from "./services/training-teams/registration-paid";

/**
 * The coaches who may deliver an offer, each with what decides whether they
 * are free at a time: schedules, blackouts, time off and calendar busy
 * blocks. Undefined when the offer has no session schedule.
 */
export async function loadSessionCoaches(input: {
  readonly organizationId: string;
  readonly itemConfiguration: Readonly<Record<string, unknown>>;
  readonly now: Date;
  /** The club's time zone, for a lesson saved without set dates. */
  readonly timezone?: string;
}): Promise<
  | {
      readonly configuration: SessionDeliveryConfiguration & {
        readonly sessionSchedule: NonNullable<
          SessionDeliveryConfiguration["sessionSchedule"]
        >;
      };
      readonly coaches: readonly SessionCoachAvailability[];
    }
  | undefined
> {
  const configuration = parseSessionDeliveryConfiguration(
    input.itemConfiguration,
    { timezone: input.timezone },
  );
  if (!configuration?.sessionSchedule) return undefined;
  const database = getDatabase();
  const [staff, busy] = await Promise.all([
    loadCoachingStaff(input.organizationId),
    database
      .select({
        personId: calendarConnections.personId,
        startsAt: calendarBusyBlocks.startsAt,
        endsAt: calendarBusyBlocks.endsAt,
      })
      .from(calendarBusyBlocks)
      .innerJoin(
        calendarConnections,
        eq(calendarBusyBlocks.calendarConnectionId, calendarConnections.id),
      )
      .where(
        and(
          eq(calendarBusyBlocks.organizationId, input.organizationId),
          eq(calendarBusyBlocks.transparency, "busy"),
          eq(calendarConnections.status, "active"),
          gt(calendarBusyBlocks.endsAt, input.now),
        ),
      )
      .limit(10_000),
  ]);
  const assigned = lessonCoaches(staff, configuration);
  const assignedCoachIds = assigned.map((coach) => coach.personId);
  // B3a: schedules, blackouts and approved time off from the new tables.
  const staffAvailability = await loadBookingAvailability({
    organizationId: input.organizationId,
    personIds: assignedCoachIds,
    range: {
      startsAt: input.now,
      endsAt: new Date(input.now.getTime() + 731 * 86_400_000),
    },
  });
  return {
    configuration: {
      ...configuration,
      sessionSchedule: configuration.sessionSchedule,
    },
    coaches: assigned.map((coach) => ({
      personId: coach.personId,
      displayName: coach.displayName,
      availability: coach.availability,
      email: coach.email ?? undefined,
      staffAvailability: staffAvailability.get(coach.personId),
      busyRanges: busy
        .filter((range) => range.personId === coach.personId)
        .map((range) => ({
          startsAt: range.startsAt.toISOString(),
          endsAt: range.endsAt.toISOString(),
        })),
    })),
  };
}

async function resolveAvailableOccurrenceCoaches(input: {
  readonly organizationId: string;
  readonly itemConfiguration: Readonly<Record<string, unknown>>;
  readonly startsAt: Date;
  readonly now: Date;
}): Promise<readonly string[]> {
  const loaded = await loadSessionCoaches(input);
  if (!loaded) return [];
  const { configuration } = loaded;
  const occurrences = generateBookableSessionOccurrences({
    configuration,
    coaches: loaded.coaches,
    now: input.now,
    horizonDays: 730,
    limit: 2_000,
  });
  return (
    occurrences
      .find((candidate) => candidate.startsAt === input.startsAt.toISOString())
      ?.availableCoaches.slice(0, configuration.requiredCoachCount)
      .map((coach) => coach.personId) ?? []
  );
}

export class CatalogCheckoutError extends Error {
  constructor(
    readonly code:
      | "CATALOG_ITEM_NOT_FOUND"
      | "CATALOG_ITEM_UNAVAILABLE"
      | "MEMBERSHIP_REQUIRED"
      | "PRICE_UNAVAILABLE"
      | "INSUFFICIENT_CREDITS"
      | "INVENTORY_UNAVAILABLE"
      | "PARTICIPANT_NOT_ALLOWED"
      | "CHECKOUT_UNAVAILABLE"
      | "ALREADY_BOOKED"
      /** The names on the booking are missing or do not fit it. */
      | "ATTENDEES_INVALID",
    message: string,
  ) {
    super(message);
    this.name = "CatalogCheckoutError";
  }
}

export interface CatalogPaymentSheet {
  readonly publishableKey: string;
  /** Absent only when a free trial starts: nothing is charged now. */
  readonly paymentIntentId?: string;
  readonly paymentIntentClientSecret?: string;
  /** A free trial: the sheet saves a payment method and takes nothing. */
  readonly setupIntentClientSecret?: string;
  readonly customerId: string;
  readonly customerSessionClientSecret: string;
}

export interface CatalogCheckoutResult {
  readonly mode:
    | "stripe"
    | "organization-credit"
    | "cash-reservation"
    | "free"
    | "awaiting-membership"
    | "unavailable";
  readonly orderId: string;
  readonly orderStatus: "pending" | "paid";
  readonly checkoutSessionId?: string;
  readonly checkoutUrl?: string;
  readonly paymentSheet?: CatalogPaymentSheet;
  /** What the sheet takes, line by line. The app shows exactly this. */
  readonly charge?: PaymentCharge;
  /**
   * Present when a required membership is bought with this purchase. The
   * purchase is held; it completes by itself when the membership is paid, and
   * is released, with nothing taken, when it is not.
   */
  readonly requiredMembership?: {
    readonly orderId: string;
    readonly title: string;
    readonly orderStatus: "pending" | "paid";
    readonly paymentSheet?: CatalogPaymentSheet;
    /** Native checkout switched off: the membership is paid on this page. */
    readonly checkoutUrl?: string;
    readonly charge?: PaymentCharge;
  };
  readonly expiresAt?: string;
  readonly paymentMethod: "card" | "credit" | "cash";
  readonly paymentOption?: "upfront" | "installments";
  readonly quantity: number;
  readonly amountMinor: number;
  readonly creditsApplied: number;
  readonly currency: CurrencyCode;
  /**
   * A demo club's paid checkout: paid with a simulated payment (method
   * `demo`), nothing charged. The UI shows "Demo: payment simulated".
   */
  readonly demoPaymentSimulated?: true;
}

export interface CatalogCheckoutStatus {
  readonly orderId: string;
  readonly orderStatus:
    | "draft"
    | "pending"
    | "paid"
    | "partially-refunded"
    | "refunded"
    | "failed"
    | "disputed"
    | "cancelled";
  readonly fulfillmentStatus?:
    "held" | "pending" | "ready" | "fulfilled" | "cancelled" | "refunded";
  readonly complete: boolean;
  readonly paymentSchedule?: Awaited<
    ReturnType<typeof loadCustomerPaymentSchedule>
  >;
  /** The session this purchase booked, so a confirmation ends on it. */
  readonly session?: {
    readonly startsAt: string;
    readonly endsAt: string;
    readonly timezone: string;
  };
}

function currency(value: string): CurrencyCode {
  if (
    value !== "USD" &&
    value !== "CAD" &&
    value !== "AUD" &&
    value !== "BRL" &&
    value !== "EUR"
  ) {
    throw new CatalogCheckoutError(
      "PRICE_UNAVAILABLE",
      "This organization currency is not supported.",
    );
  }
  return value;
}

export function catalogOrderItemKind(input: {
  readonly type: "event" | "service" | "good" | "plan";
  readonly subtype: string;
}): OrderItemKind {
  if (input.type === "event") return "registration";
  if (input.type === "service") return "booking";
  if (input.type === "good") return "merchandise";
  return input.subtype === "membership" ? "membership" : "package";
}

export function calculateCatalogInstallmentQuote(input: {
  readonly upfrontAmountMinor: number;
  readonly installmentCount: number;
  readonly priceIncreasePercent: number;
}): {
  readonly installmentAmountMinor: number;
  readonly totalAmountMinor: number;
  readonly savingsAmountMinor: number;
} {
  if (
    !Number.isSafeInteger(input.upfrontAmountMinor) ||
    input.upfrontAmountMinor < 1
  ) {
    throw new Error("Upfront amount must be a positive minor-unit amount");
  }
  if (
    !Number.isSafeInteger(input.installmentCount) ||
    input.installmentCount < 2 ||
    input.installmentCount > 24
  ) {
    throw new Error("Installment count must be between 2 and 24");
  }
  if (
    !Number.isFinite(input.priceIncreasePercent) ||
    input.priceIncreasePercent < 0 ||
    input.priceIncreasePercent > 100
  ) {
    throw new Error("Installment price increase must be between 0 and 100");
  }
  const upliftedAmountMinor = Math.round(
    input.upfrontAmountMinor * (1 + input.priceIncreasePercent / 100),
  );
  const installmentAmountMinor = Math.ceil(
    upliftedAmountMinor / input.installmentCount,
  );
  const totalAmountMinor = installmentAmountMinor * input.installmentCount;
  return {
    installmentAmountMinor,
    totalAmountMinor,
    savingsAmountMinor: totalAmountMinor - input.upfrontAmountMinor,
  };
}

function fulfillmentKind(
  item: typeof catalogItems.$inferSelect,
):
  | "registration"
  | "appointment"
  | "pickup"
  | "rental"
  | "digital-content"
  | "membership"
  | "credit-grant"
  | "package" {
  if (item.type === "event") return "registration";
  if (item.type === "service") return "appointment";
  if (item.type === "good") {
    if (item.subtype === "digital-content") return "digital-content";
    return item.subtype === "rental" ? "rental" : "pickup";
  }
  if (item.subtype === "credit-pack") return "credit-grant";
  return item.subtype === "bundle" ? "package" : "membership";
}

async function hasOrganizationMembership(
  personId: string,
  organizationId: string,
): Promise<boolean> {
  const database = getDatabase();
  const [subscription, relationship] = await Promise.all([
    database
      .select({ id: memberships.id })
      .from(memberships)
      .innerJoin(membershipTiers, eq(memberships.tierId, membershipTiers.id))
      .where(
        and(
          eq(memberships.personId, personId),
          eq(membershipTiers.organizationId, organizationId),
          inArray(memberships.status, ["active", "trialing"]),
        ),
      )
      .limit(1),
    database.query.organizationParticipants.findFirst({
      where: and(
        eq(organizationParticipants.organizationId, organizationId),
        eq(organizationParticipants.personId, personId),
        eq(organizationParticipants.relationship, "member"),
        eq(organizationParticipants.status, "active"),
      ),
    }),
  ]);
  return Boolean(subscription[0] || relationship);
}

async function membershipIncludedOffer(input: {
  readonly personId: string;
  readonly organizationId: string;
  readonly targetCatalogItemId: string;
  readonly now: Date;
}): Promise<
  | {
      readonly planCatalogItemId: string;
      readonly membershipId: string;
      readonly remainingBookings?: number;
    }
  | undefined
> {
  const database = getDatabase();
  const activeMembership = await database
    .select({
      membership: memberships,
      tier: membershipTiers,
      planCatalogItemId: catalogPrices.catalogItemId,
    })
    .from(memberships)
    .innerJoin(membershipTiers, eq(memberships.tierId, membershipTiers.id))
    .innerJoin(
      catalogPrices,
      eq(membershipTiers.stripePriceId, catalogPrices.stripePriceId),
    )
    .where(
      and(
        eq(memberships.personId, input.personId),
        eq(membershipTiers.organizationId, input.organizationId),
        inArray(memberships.status, ["active", "trialing"]),
      ),
    )
    .limit(1)
    .then((rows) => rows[0]);
  if (!activeMembership) return undefined;
  if (
    activeMembership.membership.currentPeriodEndsAt &&
    activeMembership.membership.currentPeriodEndsAt <= input.now
  ) {
    return undefined;
  }
  const includedItems = await database
    .select({
      targetCatalogItemId: catalogEntitlements.targetCatalogItemId,
    })
    .from(catalogEntitlements)
    .where(
      and(
        eq(
          catalogEntitlements.planCatalogItemId,
          activeMembership.planCatalogItemId,
        ),
        eq(catalogEntitlements.kind, "included-item"),
      ),
    );
  const includedItemIds = includedItems
    .map((entry) => entry.targetCatalogItemId)
    .filter((id): id is string => Boolean(id));
  if (!includedItemIds.includes(input.targetCatalogItemId)) return undefined;
  const accessLimit = await database.query.catalogEntitlements.findFirst({
    where: and(
      eq(
        catalogEntitlements.planCatalogItemId,
        activeMembership.planCatalogItemId,
      ),
      eq(catalogEntitlements.kind, "membership-access"),
    ),
  });
  if (!accessLimit?.quantity) {
    return {
      planCatalogItemId: activeMembership.planCatalogItemId,
      membershipId: activeMembership.membership.id,
    };
  }
  const cycleStart =
    activeMembership.membership.currentPeriodStartsAt ??
    activeMembership.membership.createdAt;
  const countResult = await database
    .select({ count: sql<number>`count(*)::integer` })
    .from(catalogFulfillments)
    .where(
      and(
        eq(catalogFulfillments.organizationId, input.organizationId),
        eq(catalogFulfillments.personId, input.personId),
        inArray(catalogFulfillments.catalogItemId, includedItemIds),
        inArray(catalogFulfillments.status, [
          "held",
          "pending",
          "ready",
          "fulfilled",
        ]),
        sql`${catalogFulfillments.createdAt} >= ${cycleStart}`,
      ),
    );
  const cycleBookingAllowance =
    accessLimit.quantity *
    membershipEntitlementMultiplier(activeMembership.tier.interval, 1);
  const remainingBookings =
    cycleBookingAllowance - (countResult[0]?.count ?? 0);
  if (remainingBookings <= 0) return undefined;
  return {
    planCatalogItemId: activeMembership.planCatalogItemId,
    membershipId: activeMembership.membership.id,
    remainingBookings,
  };
}

export async function getCatalogOfferEligibility(input: {
  readonly actor: ApiActor;
  readonly catalogItemId: string;
  /** A child the actor may book for; membership follows who attends. */
  readonly participantPersonId?: string;
  readonly now: Date;
}): Promise<{
  readonly isMember: boolean;
  readonly included: boolean;
  readonly remainingBookings?: number;
}> {
  if (!process.env.DATABASE_URL) {
    return { isMember: false, included: false };
  }
  const item = await getDatabase().query.catalogItems.findFirst({
    where: eq(catalogItems.id, input.catalogItemId),
  });
  if (!item) {
    throw new CatalogCheckoutError(
      "CATALOG_ITEM_NOT_FOUND",
      "This product was not found.",
    );
  }
  const personId = input.participantPersonId ?? input.actor.personId;
  if (personId !== input.actor.personId) {
    await assertGuardianCanBookFor({
      actor: input.actor,
      participantPersonId: personId,
    });
  }
  const isMember = await hasOrganizationMembership(
    personId,
    item.organizationId,
  );
  if (!isMember) return { isMember: false, included: false };
  const inclusion = await membershipIncludedOffer({
    personId,
    organizationId: item.organizationId,
    targetCatalogItemId: item.id,
    now: input.now,
  });
  return {
    isMember: true,
    included: Boolean(inclusion),
    remainingBookings: inclusion?.remainingBookings,
  };
}

/**
 * A guardian may book for a dependent under the same rules that let them fund
 * the dependent's wallet: an adult with a verified, reviewed guardianship
 * that carries spending approval. Checked on the primary database.
 */
export async function assertGuardianCanBookFor(input: {
  readonly actor: ApiActor;
  readonly participantPersonId: string;
}): Promise<void> {
  if (input.actor.ageBand !== "adult") {
    throw new CatalogCheckoutError(
      "PARTICIPANT_NOT_ALLOWED",
      "Only an adult parent or guardian can book for a family member.",
    );
  }
  const relationship = await getDatabase().query.guardianships.findFirst({
    where: and(
      eq(guardianships.guardianId, input.actor.personId),
      eq(guardianships.minorId, input.participantPersonId),
    ),
  });
  if (!relationship) {
    throw new CatalogCheckoutError(
      "PARTICIPANT_NOT_ALLOWED",
      "This person is not connected to your household.",
    );
  }
  if (
    !relationship.verified ||
    relationship.reviewStatus !== "verified" ||
    !relationship.canApproveSpending
  ) {
    throw new CatalogCheckoutError(
      "PARTICIPANT_NOT_ALLOWED",
      "Guardian review must be complete before you can book for this family member.",
    );
  }
}

async function holdSaleInventory(input: {
  readonly organizationId: string;
  readonly catalogVariantId: string;
  readonly orderId: string;
  readonly purpose: "sale" | "rental";
  readonly quantity: number;
  readonly now: Date;
  readonly expiresAt: Date;
}): Promise<void> {
  try {
    await getDatabase().execute(sql`
      SELECT duna_reserve_catalog_inventory(
        ${input.organizationId}::uuid,
        ${input.catalogVariantId}::uuid,
        ${input.orderId}::uuid,
        ${input.purpose}::text,
        ${input.quantity}::integer,
        ${input.now}::timestamptz,
        ${input.expiresAt}::timestamptz
      )
    `);
  } catch {
    throw new CatalogCheckoutError(
      "INVENTORY_UNAVAILABLE",
      "The requested quantity is no longer available.",
    );
  }
}

export async function releaseCatalogOrderInventory(
  organizationId: string,
  orderId: string,
  now: Date,
): Promise<void> {
  const database = getDatabase();
  const reservations = await database
    .select()
    .from(inventoryReservations)
    .where(
      and(
        eq(inventoryReservations.organizationId, organizationId),
        eq(inventoryReservations.sourceType, "catalog-order"),
        eq(inventoryReservations.sourceId, orderId),
        eq(inventoryReservations.status, "held"),
      ),
    );
  if (reservations.length === 0) return;
  for (const reservation of reservations) {
    await database
      .update(inventoryStockItems)
      .set({
        quantityReserved: sql`greatest(0, ${inventoryStockItems.quantityReserved} - ${reservation.quantity})`,
        updatedAt: now,
      })
      .where(eq(inventoryStockItems.id, reservation.inventoryStockItemId));
  }
  await database
    .update(inventoryReservations)
    .set({ status: "released", heldUntil: null, updatedAt: now })
    .where(
      and(
        eq(inventoryReservations.organizationId, organizationId),
        eq(inventoryReservations.sourceType, "catalog-order"),
        eq(inventoryReservations.sourceId, orderId),
        eq(inventoryReservations.status, "held"),
      ),
    );
}

async function versionForCatalogCheckout(input: {
  readonly item: typeof catalogItems.$inferSelect;
  readonly variant: typeof catalogVariants.$inferSelect;
  readonly price: typeof catalogPrices.$inferSelect;
  readonly now: Date;
}): Promise<string> {
  if (input.item.currentVersionId) return input.item.currentVersionId;
  const database = getDatabase();
  const id = crypto.randomUUID();
  // A one-time compatibility snapshot for catalog rows created before product
  // versioning. New edits and creations create richer revisions at save time.
  await database.batch([
    database.insert(catalogItemVersions).values({
      id,
      organizationId: input.item.organizationId,
      catalogItemId: input.item.id,
      version: 1,
      snapshot: {
        item: input.item,
        variants: [input.variant],
        prices: [input.price],
        migration: "checkout-backfill",
      },
      createdAt: input.now,
    }),
    database
      .update(catalogItems)
      .set({ currentVersionId: id, updatedAt: input.now })
      .where(
        and(
          eq(catalogItems.id, input.item.id),
          isNull(catalogItems.currentVersionId),
        ),
      ),
  ]);
  return id;
}

/**
 * Takes a catalog order's credits from the payer's club wallet and posts the
 * ledger journals, atomically (one database function). Throws when the
 * wallet cannot cover it; nothing is taken then.
 */
async function redeemCreditsForCatalogOrder(input: {
  readonly organizationId: string;
  readonly itemType: string;
  readonly payerPersonId: string;
  readonly orderId: string;
  readonly creditsApplied: number;
  readonly orderCurrency: CurrencyCode;
  readonly requestId: string;
  readonly now: Date;
}): Promise<void> {
  const database = getDatabase();
  const unit = `${input.organizationId}:CREDIT`;
  const revenueCode =
    input.itemType === "event"
      ? "EVENT_REVENUE"
      : input.itemType === "service"
        ? "SERVICE_REVENUE"
        : input.itemType === "good"
          ? "GOODS_REVENUE"
          : "MEMBERSHIP_REVENUE";
  const [
    controlAccountId,
    walletAccountId,
    deferredRevenueAccountId,
    earnedRevenueAccountId,
  ] = await Promise.all([
    ensureLedgerAccount({
      organizationId: input.organizationId,
      code: "CREDIT_REDEMPTION_CONTROL",
      name: "Credit redemption control",
      accountType: "memo",
      normalSide: "credit",
      unitKind: "organization-credit",
      unit,
    }),
    ensureLedgerAccount({
      organizationId: input.organizationId,
      ownerPersonId: input.payerPersonId,
      code: `MEMBER_CREDITS_${input.payerPersonId}`,
      name: "Member credit wallet",
      accountType: "liability",
      normalSide: "credit",
      unitKind: "organization-credit",
      unit,
    }),
    ensureLedgerAccount({
      organizationId: input.organizationId,
      code: "DEFERRED_CREDIT_REVENUE",
      name: "Deferred organization-credit revenue",
      accountType: "liability",
      normalSide: "credit",
      unitKind: "money",
      unit: input.orderCurrency,
      currency: input.orderCurrency,
    }),
    ensureLedgerAccount({
      organizationId: input.organizationId,
      code: revenueCode,
      name: revenueCode
        .toLowerCase()
        .replaceAll("_", " ")
        .replace(/^\w/, (value) => value.toUpperCase()),
      accountType: "revenue",
      normalSide: "credit",
      unitKind: "money",
      unit: input.orderCurrency,
      currency: input.orderCurrency,
    }),
  ]);
  const journalId = crypto.randomUUID();
  const moneyJournalId = crypto.randomUUID();
  await database.execute(sql`
    SELECT duna_redeem_organization_credits(
      ${input.organizationId}::uuid,
      ${input.payerPersonId}::uuid,
      ${input.orderId}::uuid,
      ${input.creditsApplied}::integer,
      ${walletAccountId}::uuid,
      ${controlAccountId}::uuid,
      ${journalId}::uuid,
      ${deferredRevenueAccountId}::uuid,
      ${earnedRevenueAccountId}::uuid,
      ${moneyJournalId}::uuid,
      ${input.orderCurrency}::text,
      ${input.requestId}::text,
      ${input.now}::timestamptz
    )
  `);
}

export async function startCatalogCheckout(input: {
  readonly actor: ApiActor;
  readonly catalogItemId: string;
  readonly catalogVariantId: string;
  readonly catalogPriceId?: string;
  readonly paymentMethod: "card" | "credit" | "cash";
  readonly paymentOption?: "upfront" | "installments";
  readonly paymentSurface?: "hosted" | "native";
  readonly promoCode?: string;
  readonly quantity: number;
  readonly catalogSessionOccurrenceId?: string;
  /**
   * Book for a dependent. The caller must be the dependent's verified
   * guardian with spending approval; the booking belongs to the dependent.
   */
  readonly participantPersonId?: string;
  /**
   * Who each place is for: the caller, a child they are the verified
   * guardian of, or a typed name. What is asked for follows the item's
   * `attendeeNames` setting.
   */
  readonly attendees?: readonly AttendeeInput[];
  /** Whose wallet pays for a dependent's booking. Defaults to the caller's. */
  readonly creditSource?: "self" | "participant";
  readonly recordingConsentAccepted?: boolean;
  readonly successUrl: string;
  readonly cancelUrl: string;
  readonly idempotencyKey: string;
  readonly membershipPolicyAccepted?: boolean;
  /** The buyer's billing location, when the native sheet needs it for tax. */
  readonly billingAddress?: NativeBillingAddress;
  /**
   * Buy the membership this purchase requires in the same confirmation. The
   * purchase is held first, then the membership is charged; the server
   * completes the purchase when the membership is paid.
   */
  readonly requiredMembership?: {
    readonly catalogItemId: string;
    readonly catalogVariantId: string;
    readonly catalogPriceId?: string;
    readonly membershipPolicyAccepted: boolean;
  };
  /** Internal: this purchase is held for the membership order named here. */
  readonly awaitingMembershipOrderId?: string;
  /** Internal: the order id to create (a bundle links its two orders). */
  readonly presetOrderId?: string;
  /**
   * Internal: the league registration this order pays for. A season's
   * hidden offer is bought only through the league join flow.
   */
  readonly leagueRegistrationId?: string;
  /**
   * Internal: the tryout registration this order pays for. A tryout's
   * hidden offer is bought only through the tryout registration.
   */
  readonly tryoutRegistrationId?: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly userAgent?: string;
  readonly now: Date;
}): Promise<CatalogCheckoutResult> {
  if (!process.env.DATABASE_URL) {
    throw new CatalogCheckoutError(
      "CHECKOUT_UNAVAILABLE",
      "Catalog checkout requires the connected Duna database.",
    );
  }
  if (input.requiredMembership) {
    return startMembershipBundleCheckout({
      ...input,
      requiredMembership: input.requiredMembership,
    });
  }
  const heldForMembership = Boolean(input.awaitingMembershipOrderId);
  const database = getDatabase();
  const row = await database
    .select({
      item: catalogItems,
      variant: catalogVariants,
      organization: organizations,
    })
    .from(catalogItems)
    .innerJoin(
      catalogVariants,
      eq(catalogVariants.catalogItemId, catalogItems.id),
    )
    .innerJoin(organizations, eq(catalogItems.organizationId, organizations.id))
    .where(
      and(
        eq(catalogItems.id, input.catalogItemId),
        eq(catalogVariants.id, input.catalogVariantId),
      ),
    )
    .limit(1)
    .then((rows) => rows[0]);
  if (!row) {
    throw new CatalogCheckoutError(
      "CATALOG_ITEM_NOT_FOUND",
      "This product was not found.",
    );
  }
  if (
    row.item.status !== "active" ||
    row.variant.status !== "active" ||
    row.item.visibility === "private"
  ) {
    throw new CatalogCheckoutError(
      "CATALOG_ITEM_UNAVAILABLE",
      "This product is not available for checkout.",
    );
  }
  if (
    typeof row.item.configuration.leagueSeasonId === "string" &&
    !input.leagueRegistrationId
  ) {
    throw new CatalogCheckoutError(
      "CATALOG_ITEM_UNAVAILABLE",
      "Join this league from its season page.",
    );
  }
  if (
    typeof row.item.configuration.tryoutId === "string" &&
    !input.tryoutRegistrationId
  ) {
    throw new CatalogCheckoutError(
      "CATALOG_ITEM_UNAVAILABLE",
      "Register for this tryout from its own page.",
    );
  }
  if (row.item.type === "good" && row.item.subtype === "digital-content") {
    if (!input.actor.organizationId) {
      throw new CatalogCheckoutError(
        "CATALOG_ITEM_UNAVAILABLE",
        "Choose an organization before purchasing this drill.",
      );
    }
    if (input.actor.organizationId === row.organization.id) {
      throw new CatalogCheckoutError(
        "CATALOG_ITEM_UNAVAILABLE",
        "Your organization already owns this drill.",
      );
    }
  }
  if (
    !Number.isSafeInteger(input.quantity) ||
    input.quantity < 1 ||
    input.quantity > 50
  ) {
    throw new CatalogCheckoutError(
      "CATALOG_ITEM_UNAVAILABLE",
      "Choose a quantity from 1 to 50.",
    );
  }
  if (row.item.type === "plan" && input.quantity !== 1) {
    throw new CatalogCheckoutError(
      "CATALOG_ITEM_UNAVAILABLE",
      "Plans must be purchased one at a time.",
    );
  }
  // Only a session has a player it is filed under; anything else (a day
  // pass, a rental) belongs to the buyer, whoever the names say it is for.
  const participantPersonId =
    row.item.type === "service"
      ? bookingParticipant({
          buyerPersonId: input.actor.personId,
          participantPersonId: input.participantPersonId,
          attendees: filledAttendees(input.attendees),
        })
      : (input.participantPersonId ?? input.actor.personId);
  const bookingForDependent = participantPersonId !== input.actor.personId;
  if (input.creditSource === "participant" && !bookingForDependent) {
    throw new CatalogCheckoutError(
      "PARTICIPANT_NOT_ALLOWED",
      "Choose the family member this booking is for.",
    );
  }
  if (bookingForDependent) {
    await assertGuardianCanBookFor({
      actor: input.actor,
      participantPersonId,
    });
    if (row.item.type !== "service") {
      throw new CatalogCheckoutError(
        "PARTICIPANT_NOT_ALLOWED",
        "Only a session can be booked for a family member.",
      );
    }
    if (
      input.creditSource === "participant" &&
      input.paymentMethod !== "credit"
    ) {
      throw new CatalogCheckoutError(
        "PARTICIPANT_NOT_ALLOWED",
        "A family member's wallet pays only with organization credits.",
      );
    }
  }
  if (row.item.type === "plan" && filledAttendees(input.attendees).length > 0) {
    throw new CatalogCheckoutError(
      "ATTENDEES_INVALID",
      "A plan belongs to the person who buys it.",
    );
  }
  let attendees: readonly Attendee[];
  try {
    attendees = await resolveAttendees({
      actor: input.actor,
      policy: catalogAttendeeNamePolicy(row.item),
      quantity: input.quantity,
      attendees: input.attendees,
      solePersonId: participantPersonId,
      registersPlayers: row.item.type === "service",
      noun: row.item.type === "service" ? "player" : "person",
      assertMayBookFor: (personId) =>
        assertGuardianCanBookFor({
          actor: input.actor,
          participantPersonId: personId,
        }),
    });
  } catch (error) {
    if (error instanceof AttendeeError) {
      throw new CatalogCheckoutError("ATTENDEES_INVALID", error.message);
    }
    throw error;
  }
  if (
    input.participantPersonId &&
    attendees.length >= input.quantity &&
    !attendees.some(({ personId }) => personId === input.participantPersonId)
  ) {
    throw new CatalogCheckoutError(
      "ATTENDEES_INVALID",
      "The player this booking is for must be one of the names on it.",
    );
  }
  const attendeePersonIds = attendees.flatMap(({ personId }) =>
    personId ? [personId] : [],
  );
  const alreadyBooked = (personId?: string) =>
    new CatalogCheckoutError(
      "ALREADY_BOOKED",
      personId && personId !== input.actor.personId
        ? `${attendees.find((entry) => entry.personId === personId)?.name ?? "This player"} is already booked for this session.`
        : new AlreadyBookedError().message,
    );
  // The participant attends; the payer's wallet is charged. They differ only
  // when a guardian pays for a dependent from the guardian's own credits.
  const payerPersonId =
    bookingForDependent && input.creditSource !== "participant"
      ? input.actor.personId
      : participantPersonId;
  const scheduleConfiguration =
    row.item.configuration.sessionSchedule &&
    typeof row.item.configuration.sessionSchedule === "object" &&
    !Array.isArray(row.item.configuration.sessionSchedule)
      ? (row.item.configuration.sessionSchedule as Readonly<
          Record<string, unknown>
        >)
      : undefined;
  const fixedSession =
    row.item.type === "service" &&
    (scheduleConfiguration?.mode === "one-off" ||
      scheduleConfiguration?.mode === "recurring");
  const virtualDeliveryConfiguration =
    row.item.configuration.virtualDelivery &&
    typeof row.item.configuration.virtualDelivery === "object" &&
    !Array.isArray(row.item.configuration.virtualDelivery)
      ? (row.item.configuration.virtualDelivery as Readonly<
          Record<string, unknown>
        >)
      : undefined;
  const recordingConsentRequired =
    row.item.type === "service" &&
    row.item.configuration.deliveryMode === "online" &&
    (virtualDeliveryConfiguration?.autoRecord === true ||
      virtualDeliveryConfiguration?.autoTranscribe === true);
  if (recordingConsentRequired && !input.recordingConsentAccepted) {
    throw new CatalogCheckoutError(
      "CHECKOUT_UNAVAILABLE",
      "Acknowledge the recording and transcript notice before purchasing this virtual session.",
    );
  }
  let occurrence = input.catalogSessionOccurrenceId
    ? await database.query.catalogSessionOccurrences.findFirst({
        where: and(
          eq(catalogSessionOccurrences.id, input.catalogSessionOccurrenceId),
          eq(catalogSessionOccurrences.catalogItemId, row.item.id),
          eq(catalogSessionOccurrences.organizationId, row.organization.id),
          eq(catalogSessionOccurrences.status, "scheduled"),
          gt(catalogSessionOccurrences.startsAt, input.now),
        ),
      })
    : undefined;
  // Offers without a group rule (their own or the club default) skip this
  // block entirely and keep their capacity-only behavior. The rule is the
  // session's snapshot, taken at its first booking (participation.md §4.3).
  const participationDecision: ParticipationDecisionRow | undefined =
    occurrence && row.item.type === "service"
      ? await ensureCatalogDecision({
          occurrence,
          item: row.item,
          now: input.now,
        })
      : undefined;
  const v1Rules = (
    decision: ParticipationDecisionRow,
    capacity: number,
  ): ParticipationRules => {
    const resolved = decisionRule(decision, capacity);
    return {
      minParticipants: resolved.minParticipants,
      maxParticipants: capacity,
      minimumPolicy: resolved.minimumPolicy,
      cutoffMinutesBeforeStart: resolved.lockMinutesBeforeStart,
      settlementBasis: resolved.legacySettlementBasis ?? "cutoff",
      creditTiers: creditTiersFromPriceTiers(resolved.tiers),
    };
  };
  let participationRules =
    occurrence && participationDecision
      ? v1Rules(participationDecision, occurrence.capacity)
      : undefined;
  if (
    occurrence &&
    participationDecision &&
    !participationDecision.outcome &&
    input.now >= effectiveLockAt(participationDecision)
  ) {
    // The lock has passed but the schedule has not decided this session
    // yet. Decide first so nobody can book into a session that is about to be
    // cancelled for missing its minimum.
    await evaluateCatalogSessionParticipation({
      occurrenceId: occurrence.id,
      organizationId: row.organization.id,
      requestId: input.requestId,
      now: input.now,
    });
    occurrence = await database.query.catalogSessionOccurrences.findFirst({
      where: and(
        eq(catalogSessionOccurrences.id, occurrence.id),
        eq(catalogSessionOccurrences.status, "scheduled"),
      ),
    });
    if (!occurrence) participationRules = undefined;
  }
  if (input.catalogSessionOccurrenceId && !occurrence) {
    const unavailable =
      await database.query.catalogSessionOccurrences.findFirst({
        where: and(
          eq(catalogSessionOccurrences.id, input.catalogSessionOccurrenceId),
          eq(catalogSessionOccurrences.catalogItemId, row.item.id),
        ),
      });
    if (unavailable?.participationOutcome === "cancel-under-minimum") {
      throw new CatalogCheckoutError(
        "CATALOG_ITEM_UNAVAILABLE",
        "This session was cancelled because it did not reach its minimum number of players.",
      );
    }
    if (unavailable?.status === "cancelled") {
      throw new CatalogCheckoutError(
        "CATALOG_ITEM_UNAVAILABLE",
        "This session was cancelled by the club.",
      );
    }
  }
  if (fixedSession && !occurrence) {
    throw new CatalogCheckoutError(
      "CATALOG_ITEM_UNAVAILABLE",
      "Choose an upcoming session that still has coach availability.",
    );
  }
  if (occurrence) {
    // Decision 5: the same person never books the same session twice.
    try {
      await assertNotAlreadyBooked({
        occurrenceId: occurrence.id,
        personIds: [...new Set([participantPersonId, ...attendeePersonIds])],
        organizationId: row.organization.id,
        surface: input.paymentSurface ?? "hosted",
        now: input.now,
      });
    } catch (error) {
      if (error instanceof AlreadyBookedError) {
        throw alreadyBooked(error.personId);
      }
      throw error;
    }
    const existing = await database
      .select({ details: catalogFulfillments.details })
      .from(catalogFulfillments)
      .where(
        and(
          eq(catalogFulfillments.catalogSessionOccurrenceId, occurrence.id),
          inArray(catalogFulfillments.status, [
            "held",
            "pending",
            "ready",
            "fulfilled",
          ]),
        ),
      );
    const reserved = existing.reduce((total, entry) => {
      const quantity = Number(entry.details.quantity ?? 1);
      return (
        total + (Number.isSafeInteger(quantity) && quantity > 0 ? quantity : 1)
      );
    }, 0);
    if (reserved + input.quantity > occurrence.capacity) {
      throw new CatalogCheckoutError(
        "CATALOG_ITEM_UNAVAILABLE",
        "That session no longer has enough open places.",
      );
    }
    if (reserved === 0) {
      const coachPersonIds = [
        ...(await resolveAvailableOccurrenceCoaches({
          organizationId: row.organization.id,
          itemConfiguration: row.item.configuration,
          startsAt: occurrence.startsAt,
          now: input.now,
        })),
      ];
      if (coachPersonIds.length === 0) {
        throw new CatalogCheckoutError(
          "CATALOG_ITEM_UNAVAILABLE",
          "That session no longer overlaps an assigned coach's availability.",
        );
      }
      await database
        .update(catalogSessionOccurrences)
        .set({ coachPersonIds, updatedAt: input.now })
        .where(eq(catalogSessionOccurrences.id, occurrence.id));
      occurrence = { ...occurrence, coachPersonIds, updatedAt: input.now };
    }
  }
  // Participation waivers are intentionally collected after a successful
  // purchase. They protect participation, never the ability to pay.
  // Membership access and member pricing follow the person who attends.
  const isMember =
    heldForMembership ||
    (await hasOrganizationMembership(participantPersonId, row.organization.id));
  // An included booking is one place: with more on the order, all are paid.
  const membershipInclusion =
    isMember && !heldForMembership && input.quantity === 1
      ? await membershipIncludedOffer({
          personId: participantPersonId,
          organizationId: row.organization.id,
          targetCatalogItemId: row.item.id,
          now: input.now,
        })
      : undefined;
  if (
    (row.item.membershipRequired || row.item.visibility === "members") &&
    !isMember
  ) {
    throw new CatalogCheckoutError(
      "MEMBERSHIP_REQUIRED",
      "An active organization membership is required.",
    );
  }
  const prices = await database
    .select()
    .from(catalogPrices)
    .where(
      and(
        eq(catalogPrices.catalogVariantId, row.variant.id),
        input.catalogPriceId
          ? eq(catalogPrices.id, input.catalogPriceId)
          : undefined,
        eq(catalogPrices.paymentKind, input.paymentMethod),
        eq(catalogPrices.active, true),
        inArray(catalogPrices.audience, [
          "everyone",
          isMember ? "member" : "non-member",
        ]),
      ),
    )
    .orderBy(
      sql`case when ${catalogPrices.audience} = ${isMember ? "member" : "non-member"} then 0 else 1 end`,
    )
    .limit(1);
  const price = prices[0];
  if (!price) {
    throw new CatalogCheckoutError(
      "PRICE_UNAVAILABLE",
      `This product does not accept ${
        input.paymentMethod === "credit"
          ? "organization credits"
          : input.paymentMethod === "cash"
            ? "pay-in-person reservations"
            : "card payment"
      }.`,
    );
  }
  const paymentPlanConfiguration =
    row.item.configuration.paymentPlan &&
    typeof row.item.configuration.paymentPlan === "object" &&
    !Array.isArray(row.item.configuration.paymentPlan)
      ? (row.item.configuration.paymentPlan as Readonly<
          Record<string, unknown>
        >)
      : undefined;
  const installmentCount =
    typeof paymentPlanConfiguration?.installmentCount === "number"
      ? Math.trunc(paymentPlanConfiguration.installmentCount)
      : 0;
  const priceIncreasePercent =
    typeof paymentPlanConfiguration?.priceIncreasePercent === "number"
      ? Math.min(
          100,
          Math.max(0, paymentPlanConfiguration.priceIncreasePercent),
        )
      : 0;
  const installmentsRequested = input.paymentOption === "installments";
  if (
    installmentsRequested &&
    (paymentPlanConfiguration?.enabled !== true ||
      installmentCount < 2 ||
      installmentCount > 24 ||
      input.paymentMethod !== "card" ||
      input.quantity !== 1 ||
      price.recurringInterval)
  ) {
    throw new CatalogCheckoutError(
      "PRICE_UNAVAILABLE",
      "This offer is not eligible for the selected installment plan.",
    );
  }
  const isMembershipPlan =
    row.item.type === "plan" && row.item.subtype === "membership";
  const subscriptionPolicy = isMembershipPlan
    ? membershipSubscriptionPolicy(row.item.configuration)
    : undefined;
  if (isMembershipPlan && !input.membershipPolicyAccepted) {
    throw new CatalogCheckoutError(
      "CHECKOUT_UNAVAILABLE",
      "Review and accept the membership renewal and cancellation terms before continuing.",
    );
  }
  if (
    subscriptionPolicy &&
    (price.recurringInterval === "month" || price.recurringInterval === "year")
  ) {
    validateMembershipSubscriptionPolicy({
      policy: subscriptionPolicy,
      billingInterval: price.recurringInterval,
      billingIntervalCount: price.recurringIntervalCount ?? undefined,
    });
  }
  const orderCurrency = currency(row.organization.currency);
  const baseUnitAmountMinor = price.amountMinor ?? 0;
  const installmentQuote = installmentsRequested
    ? calculateCatalogInstallmentQuote({
        upfrontAmountMinor: baseUnitAmountMinor,
        installmentCount,
        priceIncreasePercent,
      })
    : undefined;
  const installmentAmountMinor = installmentQuote?.installmentAmountMinor ?? 0;
  const checkoutUnitAmountMinor = installmentsRequested
    ? (installmentQuote?.totalAmountMinor ?? baseUnitAmountMinor)
    : baseUnitAmountMinor;
  const amountMinor = membershipInclusion
    ? 0
    : checkoutUnitAmountMinor * input.quantity;
  // Group-size pricing reserves the highest tier that could still apply; the
  // difference returns to the wallet once the headcount is final. When the
  // headcount is already final, the booking pays that tier and nothing more.
  const participationTiers =
    occurrence && participationRules && input.paymentMethod === "credit"
      ? participationRules.creditTiers
      : [];
  const pricedAtSettledHeadcount =
    participationTiers.length > 0 && occurrence?.participationSettledAt
      ? (occurrence.settledHeadcount ?? 0)
      : undefined;
  const participationCreditsPerPlayer =
    pricedAtSettledHeadcount === undefined
      ? reservedCreditsPerPlayer(participationTiers)
      : creditTierForHeadcount(participationTiers, pricedAtSettledHeadcount)
          ?.creditsPerPlayer;
  const creditsApplied = membershipInclusion
    ? 0
    : (participationCreditsPerPlayer ?? price.creditAmount ?? 0) *
      input.quantity;
  if (
    input.paymentMethod === "card" &&
    (!row.item.allowCard ||
      // A demo club's prices are never published to Stripe.
      (!price.stripePriceId && !isDemoOrganizationRow(row.organization)))
  ) {
    throw new CatalogCheckoutError(
      "PRICE_UNAVAILABLE",
      "Card checkout has not been provisioned for this product.",
    );
  }
  if (input.paymentMethod === "credit" && !row.item.allowCredits) {
    throw new CatalogCheckoutError(
      "PRICE_UNAVAILABLE",
      "This product does not accept organization credits.",
    );
  }
  if (input.paymentMethod === "cash" && !row.item.allowCash) {
    throw new CatalogCheckoutError(
      "PRICE_UNAVAILABLE",
      "This product does not accept pay-in-person reservations.",
    );
  }
  if (input.promoCode && input.paymentMethod !== "card") {
    throw new CatalogCheckoutError(
      "PRICE_UNAVAILABLE",
      "Promo codes apply to card purchases.",
    );
  }
  if (input.promoCode && installmentsRequested) {
    throw new CatalogCheckoutError(
      "PRICE_UNAVAILABLE",
      "Choose the upfront payment option to use a promo code.",
    );
  }
  const configuredVenueId =
    typeof row.item.configuration.venueId === "string"
      ? row.item.configuration.venueId
      : undefined;
  const venue = configuredVenueId
    ? await database.query.venues.findFirst({
        where: and(
          eq(venues.id, configuredVenueId),
          eq(venues.organizationId, row.organization.id),
        ),
      })
    : undefined;
  if (
    (row.item.configuration.deliveryMode === "venue" || configuredVenueId) &&
    !venue
  ) {
    throw new CatalogCheckoutError(
      "CATALOG_ITEM_UNAVAILABLE",
      "The venue for this offering is no longer available.",
    );
  }
  const taxLocation = venue ?? row.organization;
  const itemKind = catalogOrderItemKind(row.item);
  const hasDunaPlus =
    input.paymentMethod === "card" &&
    amountMinor > 0 &&
    itemKind !== "merchandise"
      ? await hasActiveDunaPlusMembership(input.actor.personId, input.now)
      : false;
  let promoQuote;
  if (input.promoCode && amountMinor > 0 && !membershipInclusion) {
    try {
      promoQuote = await quotePromoCode({
        organizationId: row.organization.id,
        code: input.promoCode,
        personId: input.actor.personId,
        catalogItemId: row.item.id,
        subtotalMinor: amountMinor,
        currency: orderCurrency,
        now: input.now,
      });
    } catch (error) {
      throw new CatalogCheckoutError(
        "PRICE_UNAVAILABLE",
        error instanceof Error ? error.message : "That promo code is invalid.",
      );
    }
  }
  const chargeableSubtotalMinor = promoQuote?.netSubtotalMinor ?? amountMinor;
  const commissionPolicy = resolveOrganizationCommissionPolicy(
    row.organization,
  );
  // B2: the one checkout fee composition (also behind player.fees.quote).
  const feeQuote = quoteCheckoutFees({
    currency: orderCurrency,
    isDunaPlus: hasDunaPlus,
    tender: input.paymentMethod === "card" ? "online-card" : "credits",
    items: [
      {
        id: row.variant.id,
        kind: itemKind,
        description: row.item.title,
        quantity: 1,
        unitAmountMinor:
          input.paymentMethod === "card"
            ? chargeableSubtotalMinor
            : amountMinor,
      },
    ],
    commission: {
      rateBps: commissionPolicy.rateBps,
      organizationId: row.organization.id,
      plan: commissionPolicy.effectivePlan,
      source: commissionPolicy.source,
    },
  });
  const priced = feeQuote.priced;
  const serviceFeeMinor = feeQuote.serviceFeeMinor;
  const operatorFee = feeQuote.processingFee;
  const organizationCommissionFee = feeQuote.organizationFee;
  const applicationFeeMinor = feeQuote.applicationFeeMinor;

  const orderId = input.presetOrderId ?? crypto.randomUUID();
  const orderItemId = crypto.randomUUID();
  const fulfillmentId = crypto.randomUUID();
  const checkoutExpiresAt = new Date(input.now.getTime() + 30 * 60_000);
  const cashReservationExpiresAt = new Date(
    input.now.getTime() + 24 * 60 * 60_000,
  );
  const reservationExpiresAt =
    input.paymentMethod === "cash"
      ? cashReservationExpiresAt
      : checkoutExpiresAt;
  const catalogItemVersionId = await versionForCatalogCheckout({
    item: row.item,
    variant: row.variant,
    price,
    now: input.now,
  });
  const tracksInventory =
    row.item.type === "good" &&
    row.item.configuration.inventoryTracked !== false;
  const membershipDisclosure =
    subscriptionPolicy &&
    (price.recurringInterval === "month" || price.recurringInterval === "year")
      ? membershipSubscriptionDisclosure({
          organizationName: row.organization.name,
          priceLabel: new Intl.NumberFormat("en-US", {
            style: "currency",
            currency: orderCurrency,
          }).format((price.amountMinor ?? 0) / 100),
          billingInterval: price.recurringInterval,
          policy: subscriptionPolicy,
        })
      : undefined;
  const insertCheckout = () =>
    database.batch([
      row.item.type === "good" && row.item.subtype === "digital-content"
        ? database
            .update(organizationParticipants)
            .set({ updatedAt: input.now })
            .where(sql`false`)
        : database
            .insert(organizationParticipants)
            .values(
              [
                ...new Set([
                  participantPersonId,
                  payerPersonId,
                  ...attendeePersonIds,
                ]),
              ].map((personId) => ({
                organizationId: row.organization.id,
                personId,
                relationship: "player" as const,
                status: "active" as const,
                addedByPersonId: input.actor.personId,
              })),
            )
            .onConflictDoNothing(),
      database.insert(orders).values({
        id: orderId,
        organizationId: row.organization.id,
        buyerPersonId: payerPersonId,
        status: "pending",
        currency: orderCurrency,
        subtotalMinor: priced.subtotalMinor,
        feeTotalMinor: serviceFeeMinor,
        totalMinor: priced.totalMinor,
        idempotencyKey: input.idempotencyKey,
        checkoutIpAddress: input.ipAddress,
        checkoutUserAgent: input.userAgent,
        checkoutSurface: input.paymentSurface ?? "hosted",
        expiresAt:
          input.paymentMethod === "card" || input.paymentMethod === "cash"
            ? reservationExpiresAt
            : undefined,
      }),
      database.insert(orderItems).values({
        id: orderItemId,
        orderId,
        kind: `catalog-${row.item.type}`,
        referenceId: row.variant.id,
        description: row.item.title,
        quantity: input.quantity,
        unitAmountMinor: checkoutUnitAmountMinor,
        totalAmountMinor: amountMinor,
      }),
      database.insert(catalogFulfillments).values({
        id: fulfillmentId,
        organizationId: row.organization.id,
        orderId,
        orderItemId,
        catalogItemId: row.item.id,
        catalogItemVersionId,
        catalogVariantId: row.variant.id,
        catalogSessionOccurrenceId: occurrence?.id,
        personId: participantPersonId,
        kind: fulfillmentKind(row.item),
        status: tracksInventory ? "held" : "pending",
        details: {
          paymentMethod: input.paymentMethod,
          creditsApplied,
          quantity: input.quantity,
          // Held until the required membership bought with it is paid.
          awaitingMembershipOrderId: input.awaitingMembershipOrderId,
          // Present only for a league season registration (league join flow).
          leagueRegistrationId: input.leagueRegistrationId,
          // Present only for a tryout registration.
          tryoutRegistrationId: input.tryoutRegistrationId,
          // Present only when someone books for a dependent.
          bookedByPersonId: bookingForDependent
            ? input.actor.personId
            : undefined,
          creditSource: bookingForDependent
            ? (input.creditSource ?? "self")
            : undefined,
          applicationFeeMinor,
          consumerServiceFeeMinor: serviceFeeMinor,
          operatorProcessingFeeMinor: operatorFee?.amountMinor ?? 0,
          organizationCommissionMinor:
            organizationCommissionFee?.amountMinor ?? 0,
          organizationCommissionRateBps: commissionPolicy.rateBps,
          organizationCommissionSource: commissionPolicy.source,
          dunaPlusSavingsMinor: priced.dunaPlusSavingsMinor,
          membershipIncluded: Boolean(membershipInclusion),
          membershipId: membershipInclusion?.membershipId,
          membershipPlanCatalogItemId: membershipInclusion?.planCatalogItemId,
          participation:
            occurrence && participationRules
              ? bookingParticipationSnapshot({
                  rules: participationRules,
                  creditsPerPlayer: membershipInclusion
                    ? undefined
                    : participationCreditsPerPlayer,
                  settledHeadcount: pricedAtSettledHeadcount,
                })
              : undefined,
          sessionOccurrenceId: occurrence?.id,
          // Claimed under a row lock right after this insert (last place).
          placeClaimPending: occurrence ? true : undefined,
          sessionStartsAt: occurrence?.startsAt.toISOString(),
          sessionEndsAt: occurrence?.endsAt.toISOString(),
          sessionTimezone: occurrence?.timezone,
          coachPersonIds: occurrence?.coachPersonIds,
          deliveryMode: row.item.configuration.deliveryMode,
          purchaserOrganizationId: input.actor.organizationId,
          virtualDelivery: row.item.configuration.virtualDelivery,
          recordingConsentAccepted: recordingConsentRequired,
          recordingConsentAcceptedAt: recordingConsentRequired
            ? input.now.toISOString()
            : undefined,
          paymentOption: installmentsRequested ? "installments" : "upfront",
          installmentCount: installmentsRequested
            ? installmentCount
            : undefined,
          installmentAmountMinor: installmentsRequested
            ? installmentAmountMinor
            : undefined,
          upfrontPriceMinor: installmentsRequested
            ? baseUnitAmountMinor
            : undefined,
          priceIncreasePercent: installmentsRequested
            ? priceIncreasePercent
            : undefined,
        },
      }),
      ...(attendees.length > 0
        ? [
            database.insert(catalogBookingAttendees).values(
              attendees.map((attendee) => ({
                organizationId: row.organization.id,
                catalogFulfillmentId: fulfillmentId,
                position: attendee.position,
                name: attendee.name,
                personId: attendee.personId,
              })),
            ),
          ]
        : []),
      database.insert(orderTaxContexts).values({
        orderId,
        organizationId: row.organization.id,
        source:
          row.item.type === "good" && row.item.subtype === "digital-content"
            ? "online"
            : row.item.type === "good"
              ? "shipping"
              : venue
                ? "venue"
                : row.item.configuration.deliveryMode === "online"
                  ? "online"
                  : "organization",
        venueId: venue?.id,
        addressSnapshot: {
          line1: taxLocation.addressLine1 ?? undefined,
          line2: taxLocation.addressLine2 ?? undefined,
          city: taxLocation.locality ?? undefined,
          region: taxLocation.administrativeArea ?? undefined,
          postalCode: taxLocation.postalCode ?? undefined,
          country: taxLocation.countryCode,
        },
        itemTaxCodes: [
          {
            orderItemId,
            stripeTaxCode: resolveCatalogTaxCode({
              type: row.item.type,
              subtype: row.item.subtype,
              taxable: row.item.taxable,
              explicitTaxCode: row.item.stripeTaxCode ?? undefined,
            }),
          },
        ],
        policyVersion: MARKETPLACE_TAX_POLICY_VERSION,
        currency: orderCurrency,
      }),
      ...(subscriptionPolicy && membershipDisclosure
        ? [
            database.insert(membershipPolicyAcceptances).values({
              acceptanceKey: stableHash({
                orderId,
                personId: input.actor.personId,
                policyVersion: subscriptionPolicy.version,
                disclosure: membershipDisclosure,
              }),
              orderId,
              organizationId: row.organization.id,
              catalogItemId: row.item.id,
              personId: input.actor.personId,
              policyVersion: subscriptionPolicy.version,
              policySnapshot: subscriptionPolicy,
              disclosureText: membershipDisclosure,
              disclosureTextHash: stableHash(membershipDisclosure),
              affirmativeConsent: true,
              ipAddress: input.ipAddress,
              acceptedAt: input.now,
            }),
          ]
        : []),
      ...[
        ...priced.fees,
        ...(operatorFee ? [operatorFee] : []),
        ...(organizationCommissionFee ? [organizationCommissionFee] : []),
      ]
        .filter((fee) => fee.amountMinor > 0)
        .map((fee) =>
          database.insert(appliedFees).values({
            orderId,
            ruleId: fee.id,
            payer: fee.payer,
            amountMinor: fee.amountMinor,
            currency: fee.currency,
            ruleInputs: fee.ruleInputs,
          }),
        ),
    ]);
  const automaticTaxEnabled =
    row.item.taxable &&
    automaticTaxEnabledInCurrentStripeMode(row.organization.stripeTaxEnabled);
  // Physical goods stay on the hosted page: it collects the delivery address
  // their tax and fulfilment need. Everything else is paid in the app, unless
  // the kill switch is off: then only what was native before it is.
  const nativeCheckoutOn = await isFeatureEnabled("pay.nativeCheckout", {
    organizationId: row.organization.id,
  });
  const nativePaymentEligible =
    input.paymentSurface === "native" &&
    row.item.type !== "good" &&
    (nativeCheckoutOn ||
      (!promoQuote &&
        !installmentsRequested &&
        !isMembershipPlan &&
        !automaticTaxEnabled));
  const cardChargeDue =
    input.paymentMethod === "card" && amountMinor > 0 && priced.totalMinor > 0;
  let nativeCustomerId: string | undefined;
  if (
    cardChargeDue &&
    nativePaymentEligible &&
    row.organization.stripeAccountId &&
    row.organization.stripeChargesEnabled
  ) {
    // Before anything is written or held: the buyer's payment customer, and
    // (when tax applies) a billing location the tax engine accepts.
    const nativeBuyer = await database.query.people.findFirst({
      where: eq(people.id, input.actor.personId),
    });
    nativeCustomerId = await getOrCreatePlayerStripeCustomer({
      personId: input.actor.personId,
      existingCustomerId: nativeBuyer?.stripeCustomerId ?? undefined,
      email: nativeBuyer?.email ?? undefined,
      displayName: nativeBuyer?.displayName,
    });
    if (nativeBuyer?.stripeCustomerId !== nativeCustomerId) {
      await database
        .update(people)
        .set({ stripeCustomerId: nativeCustomerId, updatedAt: input.now })
        .where(eq(people.id, input.actor.personId));
    }
    if (automaticTaxEnabled) {
      await ensureCustomerTaxLocation({
        customerId: nativeCustomerId,
        billingAddress: input.billingAddress,
      });
    }
  }
  try {
    await insertCheckout();
  } catch (error) {
    if (occurrence && isDuplicateBookingViolation(error)) {
      throw alreadyBooked(participantPersonId);
    }
    throw error;
  }
  if (occurrence) {
    const claim = await claimOccurrencePlace({
      occurrenceId: occurrence.id,
      fulfillmentId,
      now: input.now,
    });
    if (claim.status !== "claimed") {
      await database.batch([
        database
          .update(catalogFulfillments)
          .set({ status: "cancelled", updatedAt: input.now })
          .where(eq(catalogFulfillments.id, fulfillmentId)),
        database
          .update(orders)
          .set({ status: "cancelled", updatedAt: input.now })
          .where(eq(orders.id, orderId)),
      ]);
      if (claim.status === "already-booked") {
        throw alreadyBooked(claim.personId);
      }
      throw new CatalogCheckoutError(
        "CATALOG_ITEM_UNAVAILABLE",
        "That session no longer has enough open places.",
      );
    }
  }
  if (input.paymentMethod === "card" && priced.totalMinor > 0) {
    // B2: the fees charged, stored with the order (receipt evidence).
    await recordCheckoutFeeQuote({
      organizationId: row.organization.id,
      buyerPersonId: input.actor.personId,
      orderId,
      catalogItemId: row.item.id,
      surface: "web-checkout",
      currency: orderCurrency,
      itemLabel: row.item.title,
      quote: feeQuote,
      premiumApplied: hasDunaPlus && priced.dunaPlusSavingsMinor > 0,
      now: input.now,
    });
  }

  if (promoQuote) {
    try {
      await reservePromoRedemption({
        quote: promoQuote,
        organizationId: row.organization.id,
        personId: input.actor.personId,
        orderId,
        currency: orderCurrency,
        now: input.now,
      });
    } catch (error) {
      await releasePromoCodeForOrder(orderId, input.now);
      await database
        .update(orders)
        .set({ status: "cancelled", updatedAt: input.now })
        .where(eq(orders.id, orderId));
      throw new CatalogCheckoutError(
        "PRICE_UNAVAILABLE",
        error instanceof Error ? error.message : "That promo code is invalid.",
      );
    }
  }

  if (tracksInventory) {
    try {
      await holdSaleInventory({
        organizationId: row.organization.id,
        catalogVariantId: row.variant.id,
        orderId,
        purpose: row.item.subtype === "rental" ? "rental" : "sale",
        quantity: input.quantity,
        now: input.now,
        expiresAt: reservationExpiresAt,
      });
    } catch (error) {
      await releasePromoCodeForOrder(orderId, input.now);
      await database
        .update(orders)
        .set({ status: "cancelled", updatedAt: input.now })
        .where(eq(orders.id, orderId));
      throw error;
    }
  }

  if (input.paymentMethod === "credit" && !membershipInclusion) {
    const wallet = await database.query.organizationWallets.findFirst({
      where: and(
        eq(organizationWallets.organizationId, row.organization.id),
        eq(organizationWallets.personId, payerPersonId),
        eq(organizationWallets.status, "active"),
      ),
    });
    const grants = wallet
      ? await database
          .select()
          .from(organizationCreditGrants)
          .where(
            and(
              eq(organizationCreditGrants.organizationWalletId, wallet.id),
              eq(organizationCreditGrants.status, "active"),
            ),
          )
      : [];
    const allocation = allocateOrganizationCredits({
      credits: creditsApplied,
      grants: grants.map((grant) => ({
        id: grant.id,
        remainingCredits: grant.remainingCredits,
        expiresAt: grant.expiresAt?.toISOString(),
        createdAt: grant.createdAt.toISOString(),
      })),
      now: input.now.toISOString(),
    });
    if (
      !wallet ||
      creditsApplied <= 0 ||
      allocation.remainingUnfundedCredits > 0
    ) {
      await releaseCatalogOrderInventory(
        row.organization.id,
        orderId,
        input.now,
      );
      await database
        .update(orders)
        .set({ status: "cancelled", updatedAt: input.now })
        .where(eq(orders.id, orderId));
      // An unpaid booking must not keep holding a place in the session.
      await database
        .update(catalogFulfillments)
        .set({ status: "cancelled", updatedAt: input.now })
        .where(eq(catalogFulfillments.id, fulfillmentId));
      throw new CatalogCheckoutError(
        "INSUFFICIENT_CREDITS",
        `You need ${creditsApplied} ${row.organization.name} credits for this purchase.`,
      );
    }
    try {
      if (heldForMembership) {
        await database
          .update(orders)
          .set({ expiresAt: checkoutExpiresAt, updatedAt: input.now })
          .where(eq(orders.id, orderId));
      }
      await redeemCreditsForCatalogOrder({
        organizationId: row.organization.id,
        itemType: row.item.type,
        payerPersonId,
        orderId,
        creditsApplied,
        orderCurrency,
        requestId: heldForMembership ? `held:${orderId}` : input.requestId,
        now: input.now,
      });
    } catch (error) {
      await releaseCatalogOrderInventory(
        row.organization.id,
        orderId,
        input.now,
      );
      await database
        .update(orders)
        .set({ status: "cancelled", updatedAt: input.now })
        .where(eq(orders.id, orderId));
      await database
        .update(catalogFulfillments)
        .set({ status: "cancelled", updatedAt: input.now })
        .where(eq(catalogFulfillments.id, fulfillmentId));
      throw new CatalogCheckoutError(
        "INSUFFICIENT_CREDITS",
        error instanceof Error
          ? error.message
          : "Organization credits could not be applied.",
      );
    }
    if (heldForMembership) {
      // The credits are reserved in this order now, so nothing else can
      // spend them before the membership is paid. The purchase itself is not
      // fulfilled yet. Membership paid: it is fulfilled. Not paid: the
      // credits go back to the wallet (`releaseHeldCatalogOrder`).
      return {
        mode: "awaiting-membership",
        orderId,
        orderStatus: "pending",
        expiresAt: checkoutExpiresAt.toISOString(),
        paymentMethod: "credit",
        quantity: input.quantity,
        amountMinor: 0,
        creditsApplied,
        currency: orderCurrency,
      };
    }
    await fulfillPaidCatalogOrder(orderId, input.now);
    if (occurrence) {
      await afterCatalogBookingConfirmed({
        occurrenceId: occurrence.id,
        fulfillmentId,
        now: input.now,
      });
    }
    return {
      mode: "organization-credit",
      orderId,
      orderStatus: "paid",
      paymentMethod: "credit",
      quantity: input.quantity,
      amountMinor: 0,
      creditsApplied,
      currency: orderCurrency,
    };
  }

  if (input.paymentMethod === "cash" && amountMinor > 0) {
    return {
      mode: "cash-reservation",
      orderId,
      orderStatus: "pending",
      expiresAt: cashReservationExpiresAt.toISOString(),
      paymentMethod: "cash",
      quantity: input.quantity,
      amountMinor,
      creditsApplied: 0,
      currency: orderCurrency,
    };
  }

  if (heldForMembership && (amountMinor === 0 || priced.totalMinor === 0)) {
    await database
      .update(orders)
      .set({ expiresAt: checkoutExpiresAt, updatedAt: input.now })
      .where(eq(orders.id, orderId));
    return {
      mode: "awaiting-membership",
      orderId,
      orderStatus: "pending",
      expiresAt: checkoutExpiresAt.toISOString(),
      paymentMethod: input.paymentMethod,
      quantity: input.quantity,
      amountMinor: 0,
      creditsApplied: 0,
      currency: orderCurrency,
    };
  }
  if (amountMinor === 0) {
    await database
      .update(orders)
      .set({ status: "paid", updatedAt: input.now })
      .where(eq(orders.id, orderId));
    await fulfillPaidCatalogOrder(orderId, input.now);
    if (occurrence) {
      await afterCatalogBookingConfirmed({
        occurrenceId: occurrence.id,
        fulfillmentId,
        now: input.now,
      });
    }
    return {
      mode: "free",
      orderId,
      orderStatus: "paid",
      paymentMethod: input.paymentMethod,
      quantity: input.quantity,
      amountMinor: 0,
      creditsApplied: 0,
      currency: orderCurrency,
    };
  }
  if (priced.totalMinor === 0) {
    await database
      .update(orders)
      .set({ status: "paid", updatedAt: input.now })
      .where(eq(orders.id, orderId));
    await redeemPromoCodeForOrder(orderId, input.now);
    await fulfillPaidCatalogOrder(orderId, input.now);
    return {
      mode: "free",
      orderId,
      orderStatus: "paid",
      paymentMethod: "card",
      quantity: input.quantity,
      amountMinor: 0,
      creditsApplied: 0,
      currency: orderCurrency,
    };
  }
  if (isDemoOrganizationRow(row.organization) && heldForMembership) {
    // A demo club's purchase held for a membership: nothing to authorise.
    // When the membership's simulated payment lands,
    // `settleMembershipFollowOnOrders` settles this one the same way.
    await database
      .update(orders)
      .set({ expiresAt: checkoutExpiresAt, updatedAt: input.now })
      .where(eq(orders.id, orderId));
    return {
      mode: "awaiting-membership",
      orderId,
      orderStatus: "pending",
      expiresAt: checkoutExpiresAt.toISOString(),
      paymentMethod: "card",
      quantity: input.quantity,
      amountMinor,
      creditsApplied: 0,
      currency: orderCurrency,
    };
  }
  if (isDemoOrganizationRow(row.organization)) {
    // A demo club never reaches Stripe: the order is paid by a simulated
    // payment and fulfilled exactly as a paid one.
    await recordSimulatedDemoPayment({
      organizationId: row.organization.id,
      buyerPersonId: input.actor.personId,
      currency: orderCurrency,
      subtotalMinor: priced.subtotalMinor,
      totalMinor: priced.totalMinor,
      idempotencyKey: `demo:${orderId}`,
      existingOrderId: orderId,
      now: input.now,
    });
    await redeemPromoCodeForOrder(orderId, input.now);
    await fulfillPaidCatalogOrder(orderId, input.now);
    if (occurrence) {
      await afterCatalogBookingConfirmed({
        occurrenceId: occurrence.id,
        fulfillmentId,
        now: input.now,
      });
    }
    return {
      mode: "free",
      orderId,
      orderStatus: "paid",
      paymentMethod: "card",
      quantity: input.quantity,
      amountMinor,
      creditsApplied: 0,
      currency: orderCurrency,
      demoPaymentSimulated: true,
    };
  }
  if (
    !row.organization.stripeAccountId ||
    !row.organization.stripeChargesEnabled
  ) {
    await releaseCatalogOrderInventory(row.organization.id, orderId, input.now);
    await releasePromoCodeForOrder(orderId, input.now);
    await database
      .update(orders)
      .set({ status: "cancelled", updatedAt: input.now })
      .where(eq(orders.id, orderId));
    throw new CatalogCheckoutError(
      "CHECKOUT_UNAVAILABLE",
      "This organization is not ready to accept online payments.",
    );
  }
  const buyer = await database.query.people.findFirst({
    where: eq(people.id, input.actor.personId),
  });
  try {
    const recurringInterval =
      price.recurringInterval === "week" ||
      price.recurringInterval === "month" ||
      price.recurringInterval === "year"
        ? price.recurringInterval
        : undefined;
    const stripeTaxCode = resolveCatalogTaxCode({
      type: row.item.type,
      subtype: row.item.subtype,
      taxable: row.item.taxable,
      explicitTaxCode: row.item.stripeTaxCode ?? undefined,
    });
    if (nativePaymentEligible && nativeCustomerId) {
      const publishableKey = getStripePublishableKey();
      const customerId = nativeCustomerId;
      const subscription = Boolean(recurringInterval || installmentsRequested);
      if (subscription && heldForMembership) {
        throw new Error(
          "Add the membership first, then choose this plan on its own.",
        );
      }
      // One-off payments: tax from the tax engine for the same lines hosted
      // checkout bills. Subscriptions: tax on each invoice, as hosted.
      let tax: NativeTaxCalculation | undefined;
      if (!subscription && automaticTaxEnabled) {
        tax = await calculateNativePaymentTax({
          customerId,
          currency: orderCurrency,
          lines: [
            {
              reference: orderItemId,
              amountMinor: priced.subtotalMinor,
              stripeTaxCode,
              taxBehavior: await stripePriceTaxBehavior(price.stripePriceId!),
            },
            {
              reference: `${orderId}:service-fee`,
              amountMinor: serviceFeeMinor,
              stripeTaxCode: STRIPE_TAX_CODES.generalServices,
            },
          ],
        });
        await database
          .update(orderTaxContexts)
          .set({
            stripeTaxCalculationId: tax.calculationId,
            taxAmountMinor: tax.taxMinor,
          })
          .where(eq(orderTaxContexts.orderId, orderId));
      }
      if (subscription && promoQuote && !row.variant.stripeProductId) {
        throw new Error("The payment product for this offer is not ready.");
      }
      const promoCouponId =
        subscription && promoQuote
          ? await createPromoCheckoutCoupon({
              promoCodeId: promoQuote.promoCodeId,
              orderId,
              discountMinor: promoQuote.discountMinor,
              currency: orderCurrency,
              stripeProductId: row.variant.stripeProductId!,
            })
          : undefined;
      const installmentPlan = installmentsRequested
        ? {
            count: installmentCount,
            installmentAmountMinor,
            totalMinor: priced.totalMinor,
          }
        : undefined;
      const [nativePayment, customerSessionClientSecret] = await Promise.all([
        createCatalogNativePayment({
          orderId,
          personId: input.actor.personId,
          customerId,
          customerEmail: buyer?.email ?? undefined,
          organizationId: row.organization.id,
          catalogItemId: row.item.id,
          catalogVariantId: row.variant.id,
          title: row.item.title,
          stripePriceId: price.stripePriceId!,
          quantity: input.quantity,
          subtotalMinor: priced.subtotalMinor,
          serviceFeeMinor,
          currency: orderCurrency,
          applicationFeeMinor,
          organizationCommissionMinor:
            organizationCommissionFee?.amountMinor ?? 0,
          organizationCommissionRateBps: commissionPolicy.rateBps,
          connectedAccountId: row.organization.stripeAccountId,
          recurringInterval,
          recurringIntervalCount: price.recurringIntervalCount ?? undefined,
          subscriptionPolicy,
          idempotencyKey: input.idempotencyKey,
          charge: subscription
            ? undefined
            : { tax, captureLater: heldForMembership },
          automaticTaxEnabled,
          stripeTaxCode,
          discountCouponId: promoCouponId,
          promoCode: promoQuote?.code,
          installmentPlan,
        }),
        createMobilePaymentCustomerSession(customerId),
      ]);
      await database.batch([
        database
          .update(orders)
          .set({
            stripePaymentIntentId: nativePayment.paymentIntentId,
            expiresAt: checkoutExpiresAt,
            updatedAt: input.now,
          })
          .where(eq(orders.id, orderId)),
        ...(nativePayment.subscriptionId
          ? [
              database
                .update(catalogFulfillments)
                .set({
                  details: sql`${catalogFulfillments.details} || ${JSON.stringify(
                    {
                      nativeSubscriptionId: nativePayment.subscriptionId,
                      nativeTrial: Boolean(
                        nativePayment.setupIntentClientSecret,
                      ),
                    },
                  )}::jsonb`,
                  updatedAt: input.now,
                })
                .where(eq(catalogFulfillments.id, fulfillmentId)),
            ]
          : []),
      ]);
      if (installmentsRequested) {
        await createInstallmentPaymentSchedule({
          orderId,
          organizationId: row.organization.id,
          buyerPersonId: input.actor.personId,
          installmentCount,
          installmentAmountMinor,
          firstInvoiceMinor: installmentAmountMinor + serviceFeeMinor,
          totalMinor: priced.totalMinor,
          currency: orderCurrency,
          now: input.now,
        });
      }
      const firstLineMinor = installmentsRequested
        ? installmentAmountMinor
        : priced.subtotalMinor;
      const charge: PaymentCharge = {
        lines: [
          {
            label: installmentsRequested
              ? `${row.item.title} · payment 1 of ${installmentCount}`
              : row.item.title,
            amountMinor: firstLineMinor,
          },
          ...(serviceFeeMinor > 0
            ? [{ label: "Service fee", amountMinor: serviceFeeMinor }]
            : []),
        ],
        taxMinor: nativePayment.taxMinor,
        totalMinor: nativePayment.amountDueMinor,
        currency: orderCurrency,
        ...(subscription
          ? {
              recurring: {
                interval: installmentsRequested
                  ? ("month" as const)
                  : recurringInterval!,
                intervalCount: installmentsRequested
                  ? 1
                  : (price.recurringIntervalCount ?? 1),
                paymentCount: installmentsRequested
                  ? installmentCount
                  : undefined,
              },
            }
          : {}),
      };
      if (
        nativePayment.amountDueMinor > 0 &&
        charge.lines.reduce((total, line) => total + line.amountMinor, 0) +
          charge.taxMinor !==
          charge.totalMinor
      ) {
        throw new Error("The payment total does not match its quote.");
      }
      return {
        mode: heldForMembership ? "awaiting-membership" : "stripe",
        orderId,
        orderStatus: "pending",
        paymentSheet: {
          publishableKey,
          paymentIntentId: nativePayment.paymentIntentId,
          paymentIntentClientSecret: nativePayment.paymentIntentClientSecret,
          setupIntentClientSecret: nativePayment.setupIntentClientSecret,
          customerId,
          customerSessionClientSecret,
        },
        charge,
        expiresAt: checkoutExpiresAt.toISOString(),
        paymentMethod: "card",
        paymentOption: installmentsRequested ? "installments" : "upfront",
        quantity: input.quantity,
        amountMinor: nativePayment.amountDueMinor,
        creditsApplied: 0,
        currency: orderCurrency,
      };
    }
    if (heldForMembership) {
      throw new Error(
        "Add the membership first, then buy this product on its own.",
      );
    }
    if (promoQuote && !row.variant.stripeProductId) {
      throw new Error("The Stripe product for this offer is not ready.");
    }
    const promoCouponId = promoQuote
      ? await createPromoCheckoutCoupon({
          promoCodeId: promoQuote.promoCodeId,
          orderId,
          discountMinor: promoQuote.discountMinor,
          currency: orderCurrency,
          stripeProductId: row.variant.stripeProductId!,
        })
      : undefined;
    const checkout = await createCatalogCheckoutSession({
      orderId,
      personId: input.actor.personId,
      customerEmail: buyer?.email ?? undefined,
      organizationId: row.organization.id,
      catalogItemId: row.item.id,
      catalogVariantId: row.variant.id,
      title: row.item.title,
      stripePriceId: price.stripePriceId!,
      quantity: input.quantity,
      subtotalMinor: priced.subtotalMinor,
      serviceFeeMinor,
      currency: orderCurrency,
      applicationFeeMinor,
      organizationCommissionMinor: organizationCommissionFee?.amountMinor ?? 0,
      organizationCommissionRateBps: commissionPolicy.rateBps,
      connectedAccountId: row.organization.stripeAccountId,
      recurringInterval,
      recurringIntervalCount: price.recurringIntervalCount ?? undefined,
      subscriptionPolicy,
      automaticTaxEnabled,
      stripeTaxCode,
      collectShippingAddress: row.item.type === "good",
      successUrl: input.successUrl,
      cancelUrl: input.cancelUrl,
      expiresAt: checkoutExpiresAt,
      idempotencyKey: input.idempotencyKey,
      discountCouponId: promoCouponId,
      promoCode: promoQuote?.code,
      ...(installmentsRequested
        ? {
            installmentPlan: {
              count: installmentCount,
              installmentAmountMinor,
              totalMinor: priced.totalMinor,
            },
          }
        : {}),
    });
    if (!checkout.url) {
      throw new Error("The payment processor did not return a checkout URL.");
    }
    await database
      .update(orders)
      .set({
        stripeCheckoutSessionId: checkout.id,
        expiresAt: new Date(checkout.expiresAt),
        updatedAt: input.now,
      })
      .where(eq(orders.id, orderId));
    if (installmentsRequested) {
      await createInstallmentPaymentSchedule({
        orderId,
        organizationId: row.organization.id,
        buyerPersonId: input.actor.personId,
        installmentCount,
        installmentAmountMinor,
        firstInvoiceMinor: installmentAmountMinor + serviceFeeMinor,
        totalMinor: priced.totalMinor,
        currency: orderCurrency,
        now: input.now,
      });
    }
    return {
      mode: "stripe",
      orderId,
      orderStatus: "pending",
      checkoutSessionId: checkout.id,
      checkoutUrl: checkout.url,
      expiresAt: checkout.expiresAt,
      paymentMethod: "card",
      quantity: input.quantity,
      amountMinor: priced.totalMinor,
      creditsApplied: 0,
      currency: orderCurrency,
    };
  } catch (error) {
    await releaseCatalogOrderInventory(row.organization.id, orderId, input.now);
    await releasePromoCodeForOrder(orderId, input.now);
    await database.batch([
      database
        .update(orders)
        .set({ status: "cancelled", updatedAt: input.now })
        .where(eq(orders.id, orderId)),
      // An order that never reached payment must not keep its place.
      database
        .update(catalogFulfillments)
        .set({ status: "cancelled", updatedAt: input.now })
        .where(eq(catalogFulfillments.id, fulfillmentId)),
    ]);
    if (error instanceof BillingAddressRequiredError) throw error;
    throw new CatalogCheckoutError(
      "CHECKOUT_UNAVAILABLE",
      error instanceof Error ? error.message : "Checkout could not start.",
    );
  }
}

type StartCatalogCheckoutInput = Parameters<typeof startCatalogCheckout>[0];

/**
 * A purchase that needs a membership the buyer does not have yet, bought in
 * one confirmation.
 *
 * Order of events, so that the buyer ends with both or with neither:
 * 1. The purchase is checked and held as if the buyer were a member: its
 *    price, its place, and enough credits in the wallet (or, for a card
 *    purchase, an authorisation the sheet confirms but nothing takes yet).
 *    Any reason it could not be bought stops everything here, before a
 *    charge exists.
 * 2. The membership payment is created. Only this is charged by the sheet.
 * 3. When the membership is paid, the server completes the held purchase
 *    (`settleMembershipFollowOnOrders`). When it is not, the hold is released
 *    (`releaseMembershipFollowOnOrders`) and nothing was taken.
 */
async function startMembershipBundleCheckout(
  input: StartCatalogCheckoutInput & {
    readonly requiredMembership: NonNullable<
      StartCatalogCheckoutInput["requiredMembership"]
    >;
  },
): Promise<CatalogCheckoutResult> {
  const database = getDatabase();
  const { requiredMembership, ...purchase } = input;
  const [item, membershipItem] = await Promise.all([
    database.query.catalogItems.findFirst({
      where: eq(catalogItems.id, input.catalogItemId),
    }),
    database.query.catalogItems.findFirst({
      where: eq(catalogItems.id, requiredMembership.catalogItemId),
    }),
  ]);
  if (!item || !membershipItem) {
    throw new CatalogCheckoutError(
      "CATALOG_ITEM_NOT_FOUND",
      "This product was not found.",
    );
  }
  if (
    membershipItem.organizationId !== item.organizationId ||
    membershipItem.type !== "plan" ||
    membershipItem.subtype !== "membership"
  ) {
    throw new CatalogCheckoutError(
      "CATALOG_ITEM_UNAVAILABLE",
      "That membership does not belong to this club.",
    );
  }
  const participantPersonId = bookingParticipant({
    buyerPersonId: input.actor.personId,
    participantPersonId: input.participantPersonId,
    attendees: filledAttendees(input.attendees),
  });
  if (participantPersonId !== input.actor.personId) {
    throw new CatalogCheckoutError(
      "PARTICIPANT_NOT_ALLOWED",
      "Add the membership for yourself first, then book for a family member.",
    );
  }
  if (
    await hasOrganizationMembership(participantPersonId, item.organizationId)
  ) {
    // Already a member: there is nothing to bundle.
    return startCatalogCheckout(purchase);
  }
  if (item.type === "plan" && item.subtype === "membership") {
    throw new CatalogCheckoutError(
      "CATALOG_ITEM_UNAVAILABLE",
      "Choose one membership.",
    );
  }
  const included = await database.query.catalogEntitlements.findFirst({
    where: and(
      eq(catalogEntitlements.planCatalogItemId, membershipItem.id),
      eq(catalogEntitlements.kind, "included-item"),
      eq(catalogEntitlements.targetCatalogItemId, item.id),
    ),
  });
  if (included) {
    throw new CatalogCheckoutError(
      "CATALOG_ITEM_UNAVAILABLE",
      `${membershipItem.title} includes ${item.title}. Add the membership first, then book it at no extra cost.`,
    );
  }
  if (input.paymentSurface !== "native") {
    throw new CatalogCheckoutError(
      "MEMBERSHIP_REQUIRED",
      "An active organization membership is required.",
    );
  }
  const membershipOrderId = crypto.randomUUID();
  // Step 1: hold the purchase. Every failure here leaves nothing behind.
  const held = await startCatalogCheckout({
    ...purchase,
    awaitingMembershipOrderId: membershipOrderId,
    idempotencyKey: `${input.idempotencyKey}:purchase`,
  });
  // Step 2: the membership payment.
  let membership: CatalogCheckoutResult;
  try {
    membership = await startCatalogCheckout({
      actor: input.actor,
      catalogItemId: requiredMembership.catalogItemId,
      catalogVariantId: requiredMembership.catalogVariantId,
      catalogPriceId: requiredMembership.catalogPriceId,
      paymentMethod: "card",
      paymentOption: "upfront",
      paymentSurface: "native",
      quantity: 1,
      successUrl: input.successUrl,
      cancelUrl: input.cancelUrl,
      idempotencyKey: input.idempotencyKey,
      membershipPolicyAccepted: requiredMembership.membershipPolicyAccepted,
      billingAddress: input.billingAddress,
      presetOrderId: membershipOrderId,
      requestId: input.requestId,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
      now: input.now,
    });
  } catch (error) {
    await releaseHeldCatalogOrder({
      orderId: held.orderId,
      reason: "The required membership could not be started.",
      now: input.now,
    });
    throw error;
  }
  if (membership.orderStatus === "paid") {
    // A membership with nothing to pay: complete the purchase now.
    await settleMembershipFollowOnOrders({
      membershipOrderId,
      requestId: input.requestId,
      now: input.now,
    });
  }
  const heldFulfillment = await database.query.catalogFulfillments.findFirst({
    where: eq(catalogFulfillments.orderId, held.orderId),
  });
  return {
    ...held,
    orderStatus: heldFulfillment?.details.followOnSettledAt
      ? "paid"
      : "pending",
    requiredMembership: {
      orderId: membership.orderId,
      title: membershipItem.title,
      orderStatus: membership.orderStatus,
      paymentSheet: membership.paymentSheet,
      // With native checkout switched off the membership is paid on the
      // hosted page; the held purchase completes the same way when it is.
      checkoutUrl: membership.checkoutUrl,
      charge: membership.charge,
    },
  };
}

/** Orders held for a membership order, whatever their state. */
async function followOnFulfillments(membershipOrderId: string) {
  return getDatabase()
    .select()
    .from(catalogFulfillments)
    .where(
      sql`${catalogFulfillments.details}->>'awaitingMembershipOrderId' = ${membershipOrderId}`,
    );
}

/**
 * Whether a purchase is still held for its membership: made, not yet
 * completed, not released. Its order may already read `paid` when credits
 * were reserved in it.
 */
export function isHeldForMembership(
  details: Readonly<Record<string, unknown>> | undefined,
): boolean {
  return (
    typeof details?.awaitingMembershipOrderId === "string" &&
    !details.followOnSettledAt &&
    !details.followOnReleasedAt
  );
}

/**
 * Ends a held purchase whose membership was not paid: an authorisation is
 * voided, reserved credits go back to the wallet they came from, and the
 * place, stock and promo code are given back. Never touches a purchase that
 * was completed, or one whose membership was in fact paid.
 */
async function releaseHeldCatalogOrder(input: {
  readonly orderId: string;
  readonly reason: string;
  readonly now: Date;
}): Promise<void> {
  const database = getDatabase();
  const order = await database.query.orders.findFirst({
    where: eq(orders.id, input.orderId),
  });
  const fulfillment = await database.query.catalogFulfillments.findFirst({
    where: eq(catalogFulfillments.orderId, input.orderId),
  });
  if (!order?.organizationId) return;
  const held = isHeldForMembership(fulfillment?.details);
  const membershipOrderId = fulfillment?.details.awaitingMembershipOrderId;
  if (held && typeof membershipOrderId === "string") {
    const membershipOrder = await database.query.orders.findFirst({
      where: eq(orders.id, membershipOrderId),
    });
    if (membershipOrder?.status === "paid") return;
  }
  const reservedCredits =
    held &&
    order.status === "paid" &&
    fulfillment?.details.paymentMethod === "credit" &&
    Number(fulfillment.details.creditsApplied ?? 0) > 0;
  if (!reservedCredits && order.status !== "pending") return;
  if (order.stripePaymentIntentId) {
    if (!(await voidUnpaidPaymentIntent(order.stripePaymentIntentId))) return;
  }
  await releaseCatalogOrderInventory(order.organizationId, order.id, input.now);
  await releasePromoCodeForOrder(order.id, input.now);
  if (reservedCredits) {
    // The credits reserved in this order return through the order refund
    // path, the one a cancelled booking uses.
    const buyer = await database.query.people.findFirst({
      where: eq(people.id, order.buyerPersonId),
    });
    await refundOrganizationOrder({
      actor: {
        personId: order.buyerPersonId,
        displayName: buyer?.displayName ?? "Duna member",
        roles: ["player"],
        organizationId: order.organizationId,
        scopes: [],
        ageBand: "adult",
        isDemo: false,
      },
      orderId: order.id,
      amountMinor: order.totalMinor,
      disposition: "original-payment",
      reason: input.reason,
      requestId: `held-release:${order.id}`,
      now: input.now,
    });
  }
  await database.batch([
    database
      .update(orders)
      .set({ status: "cancelled", updatedAt: input.now })
      .where(and(eq(orders.id, order.id), eq(orders.status, "pending"))),
    database
      .update(catalogFulfillments)
      .set({
        status: "cancelled",
        details: sql`${catalogFulfillments.details} || ${JSON.stringify({
          followOnReleasedAt: input.now.toISOString(),
        })}::jsonb`,
        updatedAt: input.now,
      })
      .where(eq(catalogFulfillments.orderId, order.id)),
    database.insert(auditLog).values({
      organizationId: order.organizationId,
      actorType: "system",
      action: "catalog.held_order_released",
      entityType: "order",
      entityId: order.id,
      reason: input.reason,
      traceId: order.id,
      createdAt: input.now,
    }),
  ]);
}

/**
 * A membership was not paid (cancelled, declined for good, or expired): every
 * purchase held for it is released. Nothing was taken for them.
 */
export async function releaseMembershipFollowOnOrders(input: {
  readonly membershipOrderId: string;
  readonly now: Date;
}): Promise<void> {
  for (const fulfillment of await followOnFulfillments(
    input.membershipOrderId,
  )) {
    await releaseHeldCatalogOrder({
      orderId: fulfillment.orderId,
      reason: "The required membership was not paid.",
      now: input.now,
    });
  }
}

/**
 * A membership was paid: completes every purchase held for it. Nothing here
 * can refuse: the price, the place and the credits were all secured when the
 * hold was made (credits are already reserved in the held order), and this
 * does not ask again whether the buyer is a member, because the paid
 * membership order it runs for is the proof. A card purchase's
 * authorisation, which the buyer confirmed in the sheet, is captured and its
 * own payment webhook marks it paid. Safe to run more than once.
 */
export async function settleMembershipFollowOnOrders(input: {
  readonly membershipOrderId: string;
  readonly requestId: string;
  readonly now: Date;
}): Promise<void> {
  const database = getDatabase();
  const membershipOrder = await database.query.orders.findFirst({
    where: eq(orders.id, input.membershipOrderId),
  });
  if (membershipOrder?.status !== "paid") return;
  for (const fulfillment of await followOnFulfillments(
    input.membershipOrderId,
  )) {
    if (!isHeldForMembership(fulfillment.details)) continue;
    const order = await database.query.orders.findFirst({
      where: eq(orders.id, fulfillment.orderId),
    });
    if (!order?.organizationId) continue;
    const settled = database
      .update(catalogFulfillments)
      .set({
        details: sql`${catalogFulfillments.details} || ${JSON.stringify({
          followOnSettledAt: input.now.toISOString(),
        })}::jsonb`,
        updatedAt: input.now,
      })
      .where(eq(catalogFulfillments.id, fulfillment.id));
    if (fulfillment.details.paymentMethod === "cash") {
      await settled;
      continue;
    }
    if (order.stripePaymentIntentId) {
      if (order.status === "pending") {
        await captureAuthorizedPaymentIntent({
          paymentIntentId: order.stripePaymentIntentId,
          orderId: order.id,
        });
      } else if (order.status !== "paid") {
        // An ended purchase is never marked settled (FINDINGS F1): it was
        // not delivered, and saying "settled" hid that.
        continue;
      }
      // Its own payment webhook (or the direct read) marks it paid and
      // fulfils it.
      await settled;
      continue;
    }
    if (
      order.status === "pending" &&
      order.totalMinor > 0 &&
      (await isDemoOrganization(order.organizationId))
    ) {
      // A demo club's held card purchase: paid by a simulated payment.
      await recordSimulatedDemoPayment({
        organizationId: order.organizationId,
        buyerPersonId: order.buyerPersonId ?? fulfillment.personId,
        currency: order.currency,
        subtotalMinor: order.subtotalMinor,
        feeTotalMinor: order.feeTotalMinor,
        taxTotalMinor: order.taxTotalMinor,
        totalMinor: order.totalMinor,
        idempotencyKey: `demo:${order.id}`,
        existingOrderId: order.id,
        now: input.now,
      });
      await redeemPromoCodeForOrder(order.id, input.now);
    } else if (order.status === "pending") {
      // Nothing to pay and no credits: a free purchase.
      await database
        .update(orders)
        .set({ status: "paid", updatedAt: input.now })
        .where(and(eq(orders.id, order.id), eq(orders.status, "pending")));
    } else if (order.status !== "paid") {
      continue;
    }
    await settled;
    await fulfillPaidCatalogOrder(order.id, input.now);
    if (fulfillment.catalogSessionOccurrenceId) {
      await afterCatalogBookingConfirmed({
        occurrenceId: fulfillment.catalogSessionOccurrenceId,
        fulfillmentId: fulfillment.id,
        now: input.now,
      });
    }
  }
}

export async function postCapturedCatalogPaymentJournal(input: {
  readonly order: typeof orders.$inferSelect;
  readonly payment: typeof payments.$inferSelect;
  readonly fulfillment: typeof catalogFulfillments.$inferSelect;
  readonly item: typeof catalogItems.$inferSelect;
  readonly now: Date;
}): Promise<void> {
  if (
    !input.order.organizationId ||
    input.order.totalMinor <= 0 ||
    input.order.status !== "paid"
  ) {
    return;
  }
  const database = getDatabase();
  const idempotencyKey = `catalog-payment:${input.payment.id}:money`;
  const existing = await database.query.ledgerJournals.findFirst({
    where: and(
      eq(ledgerJournals.organizationId, input.order.organizationId),
      eq(ledgerJournals.idempotencyKey, idempotencyKey),
    ),
  });
  if (existing) return;

  const captureRatio = Math.min(
    1,
    input.payment.amountMinor / input.order.totalMinor,
  );
  const configuredFee = input.fulfillment.details.applicationFeeMinor;
  const applicationFeeMinor =
    typeof configuredFee === "number" &&
    Number.isSafeInteger(configuredFee) &&
    configuredFee > 0
      ? Math.min(
          input.payment.amountMinor,
          Math.round(configuredFee * captureRatio),
        )
      : 0;
  const configuredConsumerServiceFee =
    input.fulfillment.details.consumerServiceFeeMinor;
  const consumerServiceFeeMinor =
    typeof configuredConsumerServiceFee === "number" &&
    Number.isSafeInteger(configuredConsumerServiceFee) &&
    configuredConsumerServiceFee >= 0
      ? Math.min(
          applicationFeeMinor,
          Math.round(configuredConsumerServiceFee * captureRatio),
        )
      : Math.min(
          applicationFeeMinor,
          Math.round(input.order.feeTotalMinor * captureRatio),
        );
  const configuredOperatorProcessingFee =
    input.fulfillment.details.operatorProcessingFeeMinor;
  const remainingOperatorFees = applicationFeeMinor - consumerServiceFeeMinor;
  const operatorProcessingFeeMinor =
    typeof configuredOperatorProcessingFee === "number" &&
    Number.isSafeInteger(configuredOperatorProcessingFee) &&
    configuredOperatorProcessingFee >= 0
      ? Math.min(
          remainingOperatorFees,
          Math.round(configuredOperatorProcessingFee * captureRatio),
        )
      : remainingOperatorFees;
  const configuredOrganizationCommission =
    input.fulfillment.details.organizationCommissionMinor;
  const organizationCommissionMinor =
    typeof configuredOrganizationCommission === "number" &&
    Number.isSafeInteger(configuredOrganizationCommission) &&
    configuredOrganizationCommission >= 0
      ? Math.min(
          remainingOperatorFees - operatorProcessingFeeMinor,
          Math.round(configuredOrganizationCommission * captureRatio),
        )
      : 0;
  const capturedTaxMinor = Math.min(
    input.payment.amountMinor,
    Math.round(input.order.taxTotalMinor * captureRatio),
  );
  const capturedSubtotalMinor = Math.max(
    0,
    input.payment.amountMinor - consumerServiceFeeMinor - capturedTaxMinor,
  );
  const clearingMinor = input.payment.amountMinor - applicationFeeMinor;
  const creditPack =
    input.item.type === "plan" && input.item.subtype === "credit-pack";
  const revenueCode =
    input.item.type === "event"
      ? "EVENT_REVENUE"
      : input.item.type === "service"
        ? "SERVICE_REVENUE"
        : input.item.type === "good"
          ? "GOODS_REVENUE"
          : input.item.subtype === "membership"
            ? "MEMBERSHIP_REVENUE"
            : "PLAN_REVENUE";
  const [
    clearingId,
    processingFeeExpenseId,
    organizationFeeExpenseId,
    revenueId,
    taxPayableId,
  ] = await Promise.all([
    clearingMinor > 0
      ? ensureLedgerAccount({
          organizationId: input.order.organizationId,
          code: "STRIPE_CLEARING",
          name: "Payment processor clearing",
          accountType: "asset",
          normalSide: "debit",
          unitKind: "money",
          unit: input.order.currency,
          currency: input.order.currency,
        })
      : Promise.resolve(undefined),
    operatorProcessingFeeMinor > 0
      ? ensureLedgerAccount({
          organizationId: input.order.organizationId,
          code: "PAYMENT_PROCESSING_FEES",
          name: "Payment processing fees",
          accountType: "expense",
          normalSide: "debit",
          unitKind: "money",
          unit: input.order.currency,
          currency: input.order.currency,
        })
      : Promise.resolve(undefined),
    organizationCommissionMinor > 0
      ? ensureLedgerAccount({
          organizationId: input.order.organizationId,
          code: "DUNA_PLATFORM_FEES",
          name: "Duna platform fees",
          accountType: "expense",
          normalSide: "debit",
          unitKind: "money",
          unit: input.order.currency,
          currency: input.order.currency,
        })
      : Promise.resolve(undefined),
    ensureLedgerAccount({
      organizationId: input.order.organizationId,
      code: creditPack ? "DEFERRED_CREDIT_REVENUE" : revenueCode,
      name: creditPack
        ? "Deferred organization-credit revenue"
        : revenueCode
            .toLowerCase()
            .replaceAll("_", " ")
            .replace(/^\w/, (value) => value.toUpperCase()),
      accountType: creditPack ? "liability" : "revenue",
      normalSide: "credit",
      unitKind: "money",
      unit: input.order.currency,
      currency: input.order.currency,
    }),
    capturedTaxMinor > 0
      ? ensureLedgerAccount({
          organizationId: input.order.organizationId,
          code: "SALES_TAX_PAYABLE",
          name: "Sales tax payable",
          accountType: "liability",
          normalSide: "credit",
          unitKind: "money",
          unit: input.order.currency,
          currency: input.order.currency,
        })
      : Promise.resolve(undefined),
  ]);
  const postings: LedgerPosting[] = [];
  if (clearingId && clearingMinor > 0) {
    postings.push({
      accountId: clearingId,
      side: "debit",
      amount: clearingMinor,
      unit: input.order.currency,
      unitKind: "money",
      currency: input.order.currency,
    });
  }
  if (processingFeeExpenseId && operatorProcessingFeeMinor > 0) {
    postings.push({
      accountId: processingFeeExpenseId,
      side: "debit",
      amount: operatorProcessingFeeMinor,
      unit: input.order.currency,
      unitKind: "money",
      currency: input.order.currency,
    });
  }
  if (organizationFeeExpenseId && organizationCommissionMinor > 0) {
    postings.push({
      accountId: organizationFeeExpenseId,
      side: "debit",
      amount: organizationCommissionMinor,
      unit: input.order.currency,
      unitKind: "money",
      currency: input.order.currency,
    });
  }
  if (capturedSubtotalMinor > 0) {
    postings.push({
      accountId: revenueId,
      side: "credit",
      amount: capturedSubtotalMinor,
      unit: input.order.currency,
      unitKind: "money",
      currency: input.order.currency,
    });
  }
  if (taxPayableId && capturedTaxMinor > 0) {
    postings.push({
      accountId: taxPayableId,
      side: "credit",
      amount: capturedTaxMinor,
      unit: input.order.currency,
      unitKind: "money",
      currency: input.order.currency,
    });
  }
  assertBalancedJournal(postings);
  const journalId = crypto.randomUUID();
  await database.batch([
    database.insert(ledgerJournals).values({
      id: journalId,
      organizationId: input.order.organizationId,
      idempotencyKey,
      sourceType: "payment-capture",
      sourceId: input.payment.id,
      description: `Payment captured · ${input.item.title}`,
      status: "draft",
      actorPersonId: input.order.buyerPersonId,
      occurredAt: input.now,
      metadata: {
        catalogItemId: input.item.id,
        catalogVariantId: input.fulfillment.catalogVariantId,
        applicationFeeMinor,
        consumerServiceFeeMinor,
        operatorProcessingFeeMinor,
        organizationCommissionMinor,
        orderId: input.order.id,
        paymentId: input.payment.id,
        capturedMinor: input.payment.amountMinor,
        taxTotalMinor: capturedTaxMinor,
        deferredRevenue: creditPack,
      },
    }),
    database.insert(ledgerEntries).values(
      postings.map((posting, sequence) => ({
        id: crypto.randomUUID(),
        organizationId: input.order.organizationId!,
        journalId,
        sequence,
        ...posting,
      })),
    ),
    database
      .update(ledgerJournals)
      .set({ status: "posted", postedAt: input.now })
      .where(eq(ledgerJournals.id, journalId)),
  ]);
}

export async function postCatalogPaymentCapture(
  orderId: string,
  paymentId: string,
  now = new Date(),
): Promise<void> {
  const database = getDatabase();
  const [order, payment, fulfillment] = await Promise.all([
    database.query.orders.findFirst({ where: eq(orders.id, orderId) }),
    database.query.payments.findFirst({ where: eq(payments.id, paymentId) }),
    database.query.catalogFulfillments.findFirst({
      where: eq(catalogFulfillments.orderId, orderId),
    }),
  ]);
  if (!order?.organizationId || !payment || !fulfillment) return;
  const legacyJournal = await database.query.ledgerJournals.findFirst({
    where: and(
      eq(ledgerJournals.organizationId, order.organizationId),
      eq(ledgerJournals.idempotencyKey, `catalog-order:${order.id}:money`),
    ),
  });
  if (legacyJournal) return;
  const item = await database.query.catalogItems.findFirst({
    where: eq(catalogItems.id, fulfillment.catalogItemId),
  });
  if (!item) return;
  await postCapturedCatalogPaymentJournal({
    order,
    payment,
    fulfillment,
    item,
    now,
  });
}

export async function fulfillPaidCatalogOrder(
  orderId: string,
  now = new Date(),
): Promise<void> {
  const database = getDatabase();
  const order = await database.query.orders.findFirst({
    where: eq(orders.id, orderId),
  });
  if (!order || order.status !== "paid" || !order.organizationId) return;
  const fulfillment = await database.query.catalogFulfillments.findFirst({
    where: eq(catalogFulfillments.orderId, order.id),
  });
  if (!fulfillment) return;
  const item = await database.query.catalogItems.findFirst({
    where: eq(catalogItems.id, fulfillment.catalogItemId),
  });
  if (!item) throw new Error("Paid catalog item was not found.");
  if (fulfillment.status === "fulfilled" || fulfillment.status === "ready") {
    if (item.type === "service" && fulfillment.catalogSessionOccurrenceId) {
      await queueVirtualSessionDelivery({ fulfillmentId: fulfillment.id, now });
    }
    return;
  }
  const payment = await database.query.payments.findFirst({
    where: and(
      eq(payments.orderId, order.id),
      eq(payments.status, "succeeded"),
    ),
    orderBy: [desc(payments.createdAt)],
  });
  if (payment) {
    await postCatalogPaymentCapture(order.id, payment.id, now);
  }

  if (item.type === "good" && item.subtype === "digital-content") {
    const trainingDrillId =
      typeof item.configuration.trainingDrillId === "string"
        ? item.configuration.trainingDrillId
        : undefined;
    const purchaserOrganizationId =
      typeof fulfillment.details.purchaserOrganizationId === "string"
        ? fulfillment.details.purchaserOrganizationId
        : undefined;
    if (!trainingDrillId || !purchaserOrganizationId) {
      throw new Error(
        "A drill marketplace purchase requires an active buyer organization.",
      );
    }
    if (purchaserOrganizationId === order.organizationId) {
      throw new Error("The publisher organization already owns this drill.");
    }
    await database.batch([
      database
        .insert(trainingDrillLicenses)
        .values({
          drillId: trainingDrillId,
          sellerOrganizationId: order.organizationId!,
          buyerOrganizationId: purchaserOrganizationId,
          catalogFulfillmentId: fulfillment.id,
          status: "active",
          grantedAt: now,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [
            trainingDrillLicenses.drillId,
            trainingDrillLicenses.buyerOrganizationId,
          ],
          set: {
            catalogFulfillmentId: fulfillment.id,
            status: "active",
            grantedAt: now,
            revokedAt: null,
            updatedAt: now,
          },
        }),
      database
        .update(catalogFulfillments)
        .set({ status: "fulfilled", fulfilledAt: now, updatedAt: now })
        .where(eq(catalogFulfillments.id, fulfillment.id)),
    ]);
  } else if (item.type === "good") {
    const reservations = await database
      .select({
        reservation: inventoryReservations,
        stock: inventoryStockItems,
      })
      .from(inventoryReservations)
      .innerJoin(
        inventoryStockItems,
        eq(inventoryReservations.inventoryStockItemId, inventoryStockItems.id),
      )
      .where(
        and(
          eq(inventoryReservations.organizationId, order.organizationId),
          eq(inventoryReservations.sourceType, "catalog-order"),
          eq(inventoryReservations.sourceId, order.id),
          eq(inventoryReservations.status, "held"),
        ),
      );
    for (const { reservation, stock } of reservations) {
      await database.batch([
        database
          .update(inventoryStockItems)
          .set({
            quantityOnHand: sql`${inventoryStockItems.quantityOnHand} - ${reservation.quantity}`,
            quantityReserved: sql`${inventoryStockItems.quantityReserved} - ${reservation.quantity}`,
            updatedAt: now,
          })
          .where(eq(inventoryStockItems.id, reservation.inventoryStockItemId)),
        database
          .insert(inventoryMovements)
          .values({
            organizationId: order.organizationId!,
            inventoryStockItemId: reservation.inventoryStockItemId,
            kind: item.subtype === "rental" ? "rent-out" : "sale",
            quantityDelta: -reservation.quantity,
            unitCostMinor: stock.unitCostMinor,
            totalCostMinor:
              stock.unitCostMinor === null
                ? undefined
                : stock.unitCostMinor * reservation.quantity,
            currency: stock.currency,
            sourceType: "catalog-order",
            sourceId: order.id,
            idempotencyKey: `${order.id}:${reservation.id}:fulfill`,
            actorPersonId: order.buyerPersonId,
            reason:
              item.subtype === "rental"
                ? "Equipment checked out through a paid catalog order."
                : "Inventory fulfilled through a paid catalog order.",
            occurredAt: now,
          })
          .onConflictDoNothing(),
      ]);
    }
    await database.batch([
      database
        .update(inventoryReservations)
        .set({ status: "confirmed", heldUntil: null, updatedAt: now })
        .where(
          and(
            eq(inventoryReservations.organizationId, order.organizationId),
            eq(inventoryReservations.sourceType, "catalog-order"),
            eq(inventoryReservations.sourceId, order.id),
            eq(inventoryReservations.status, "held"),
          ),
        ),
      database
        .update(catalogFulfillments)
        .set({
          status: item.subtype === "rental" ? "fulfilled" : "ready",
          fulfilledAt: item.subtype === "rental" ? now : undefined,
          updatedAt: now,
        })
        .where(eq(catalogFulfillments.id, fulfillment.id)),
    ]);
  } else if (item.type === "plan" && item.subtype === "credit-pack") {
    const entitlement = await database.query.catalogEntitlements.findFirst({
      where: and(
        eq(catalogEntitlements.planCatalogItemId, item.id),
        eq(catalogEntitlements.kind, "credit-grant"),
      ),
    });
    if (!entitlement?.quantity) {
      throw new Error("Paid credit pack is missing its credit grant.");
    }
    const buyer = await database.query.people.findFirst({
      where: eq(people.id, order.buyerPersonId),
    });
    const grant = await issueOrganizationCredits({
      actor: {
        personId: order.buyerPersonId,
        displayName: buyer?.displayName ?? "Duna member",
        roles: ["player"],
        organizationId: order.organizationId,
        scopes: ["wallet:write"],
        ageBand: "adult",
        isDemo: false,
      },
      personId: order.buyerPersonId,
      credits: entitlement.quantity,
      valueMinor: order.subtotalMinor,
      currency: order.currency,
      valueSource: "paid-credit-pack",
      sourceOrderId: order.id,
      reason: `Credit pack fulfilled from order ${order.id}.`,
      requestId: `catalog-order:${order.id}:credit-grant`,
      now,
    });
    await database.batch([
      database
        .update(organizationCreditGrants)
        .set({ catalogItemId: item.id, updatedAt: now })
        .where(eq(organizationCreditGrants.id, grant.id)),
      database
        .update(catalogFulfillments)
        .set({ status: "fulfilled", fulfilledAt: now, updatedAt: now })
        .where(eq(catalogFulfillments.id, fulfillment.id)),
    ]);
  } else if (item.type === "plan" && item.subtype === "membership") {
    await database
      .update(catalogFulfillments)
      .set({ status: "pending", updatedAt: now })
      .where(eq(catalogFulfillments.id, fulfillment.id));
  } else if (typeof fulfillment.details.leagueRegistrationId === "string") {
    await confirmPaidLeagueRegistration({
      registrationId: fulfillment.details.leagueRegistrationId,
      orderId: order.id,
      now,
    });
    await database
      .update(catalogFulfillments)
      .set({ status: "fulfilled", fulfilledAt: now, updatedAt: now })
      .where(eq(catalogFulfillments.id, fulfillment.id));
  } else if (typeof fulfillment.details.tryoutRegistrationId === "string") {
    await confirmPaidTryoutRegistration({
      registrationId: fulfillment.details.tryoutRegistrationId,
      orderId: order.id,
      now,
    });
    await database
      .update(catalogFulfillments)
      .set({ status: "fulfilled", fulfilledAt: now, updatedAt: now })
      .where(eq(catalogFulfillments.id, fulfillment.id));
  } else {
    await database
      .update(catalogFulfillments)
      .set({ status: "ready", updatedAt: now })
      .where(eq(catalogFulfillments.id, fulfillment.id));
  }

  await database.insert(auditLog).values({
    organizationId: order.organizationId,
    actorType: "system",
    action: "catalog.order_fulfilled",
    entityType: "catalog-fulfillment",
    entityId: fulfillment.id,
    afterHash: stableHash({
      orderId: order.id,
      catalogItemId: item.id,
      kind: fulfillment.kind,
    }),
    reason: "Paid catalog order projected into its fulfillment rail.",
    traceId: order.id,
    createdAt: now,
  });

  if (item.type === "service" && fulfillment.catalogSessionOccurrenceId) {
    await queueVirtualSessionDelivery({
      fulfillmentId: fulfillment.id,
      now,
    });
  }
}

export async function getCatalogCheckoutStatus(
  input: {
    readonly checkoutSessionId?: string;
    readonly orderId?: string;
  },
  personId: string,
): Promise<CatalogCheckoutStatus> {
  const database = getDatabase();
  const order = await database.query.orders.findFirst({
    where: and(
      or(
        input.checkoutSessionId
          ? eq(orders.stripeCheckoutSessionId, input.checkoutSessionId)
          : undefined,
        input.orderId ? eq(orders.id, input.orderId) : undefined,
      ),
      eq(orders.buyerPersonId, personId),
    ),
  });
  if (!order) {
    throw new CatalogCheckoutError(
      "CATALOG_ITEM_NOT_FOUND",
      "Catalog checkout was not found.",
    );
  }
  const fulfillment = await database.query.catalogFulfillments.findFirst({
    where: eq(catalogFulfillments.orderId, order.id),
  });
  const paymentSchedule = await loadCustomerPaymentSchedule({
    orderId: order.id,
    buyerPersonId: personId,
  });
  const session = fulfillment?.catalogSessionOccurrenceId
    ? await database.query.catalogSessionOccurrences.findFirst({
        where: eq(
          catalogSessionOccurrences.id,
          fulfillment.catalogSessionOccurrenceId,
        ),
      })
    : undefined;
  return {
    orderId: order.id,
    ...(session
      ? {
          session: {
            startsAt: session.startsAt.toISOString(),
            endsAt: session.endsAt.toISOString(),
            timezone: session.timezone,
          },
        }
      : {}),
    orderStatus: order.status,
    fulfillmentStatus:
      fulfillment?.status === "held" ||
      fulfillment?.status === "pending" ||
      fulfillment?.status === "ready" ||
      fulfillment?.status === "fulfilled" ||
      fulfillment?.status === "cancelled" ||
      fulfillment?.status === "refunded"
        ? fulfillment.status
        : undefined,
    complete:
      order.status === "paid" &&
      (!paymentSchedule || paymentSchedule.paidMinor > 0) &&
      Boolean(
        fulfillment &&
        ["ready", "fulfilled", "pending"].includes(fulfillment.status),
      ),
    paymentSchedule,
  };
}
