import { processWebsiteStripeEvent } from "./website-billing";
import { processConciergeDelivery } from "./services/concierge/delivery";
import { deliverLiveNotices } from "./services/live/notify";
import type Stripe from "stripe";
import { log, report } from "@duna/observability";
import { syncPayAccount } from "./services/pay/account";
import {
  appliedFees,
  auditLog,
  catalogItems,
  catalogEntitlements,
  catalogFulfillments,
  catalogPrices,
  courtBookingParticipants,
  courtBookings,
  getDatabase,
  isDatabaseConfigured,
  memberships,
  membershipPolicyAcceptances,
  membershipInvoiceTransactions,
  membershipTiers,
  operatorPaymentCollections,
  operatorPaymentEvents,
  orderItems,
  orders,
  orderTaxContexts,
  organizations,
  paymentScheduleInstallments,
  paymentSchedules,
  payments,
  people,
  pickupParticipants,
  registrations,
  tickets,
  webhookEvents,
  trainingTryoutRegistrations,
  workflowJobs,
} from "@duna/db";
import {
  isOrganizationPlanId,
  membershipEntitlementMultiplier,
  ORGANIZATION_VIDEO_ADD_ONS,
  type MembershipSubscriptionPolicy,
} from "@duna/core";
import { and, asc, eq, gt, inArray, lt, lte, ne, or, sql } from "drizzle-orm";
import { refundUnappliedPayment } from "./automatic-refunds";
import { afterSharedBookingPayment } from "./services/shared-bookings/settlement";
import {
  releaseMembershipFollowOnOrders,
  settleMembershipFollowOnOrders,
} from "./catalog-checkout";
import {
  fulfillPaidCatalogOrder,
  releaseCatalogOrderInventory,
} from "./catalog-checkout";
import { ensureCourtBookingMatchForOrder } from "./database-repository";
import { reconcileTeamEntryPayment } from "./checkout";
import { reconcilePaidOrderDivisionSelections } from "./event-operations-service";
import {
  containAccountMedia,
  permanentlyDeleteAccount,
} from "./account-deletion";
import { issueOrganizationCredits } from "./catalog-service";
import { synchronizeIdentityVerification } from "./identity-verification";
import {
  processPlayerSourceConnection,
  processSandAutoApproveMatch,
} from "./sand-data/service";
import { connectAccountMoneyReady } from "./stripe-connect";
import {
  organizationSubscriptionIsActive,
  synchronizeOrganizationFeeMetadata,
} from "./organization-billing";
import {
  capCatalogInstallmentSubscription,
  recordNativeTaxTransaction,
  reverseNativeTaxTransaction,
  organizationPlanForPriceId,
  organizationVideoPriceKindForPriceId,
  ensureMembershipSubscriptionSchedule,
  getStripeClient,
  retrieveChargeSettlementAvailableAt,
  retrieveStripePaymentLineage,
  withholdDestinationChargeTax,
  withholdDestinationChargePlatformFee,
} from "./payments";
import { processMessageSafetyWorkflow } from "./duna-ai-support";
import {
  dispatchMessagingPushNotifications,
  processMessagingPushReceipts,
} from "./messaging-notifications";
import {
  postReconciledPaymentJournal,
  recordPaymentFundSchedule,
  recordStripePaymentLineage,
  synchronizeMoneyDispute,
  synchronizeMoneyPayout,
  synchronizeMoneyRefund,
} from "./money-service";
import {
  attachInstallmentSubscription,
  findPaymentScheduleBySubscription,
  markInstallmentFailed,
  recordInstallmentPayment,
} from "./payment-schedules";
import { sendTransactionalEmail } from "./resend";
import {
  PREMIUM_DOUBLE_BILLING_JOB,
  queuePremiumDoubleBillingCheck,
  resolvePremiumDoubleBilling,
} from "./services/premium-iap/double-billing";
import {
  redeemPromoCodeForOrder,
  releasePromoCodeForOrder,
} from "./promo-codes";

export { connectAccountMoneyReady } from "./stripe-connect";

export type WorkflowStatus =
  "queued" | "running" | "retry" | "succeeded" | "failed";

export interface WorkflowJobResult {
  readonly id: string;
  readonly kind: string;
  readonly status: WorkflowStatus;
  readonly attempts: number;
  readonly completedAt?: string;
}

export function retryDelayMilliseconds(attempt: number): number {
  if (!Number.isSafeInteger(attempt) || attempt < 1) {
    throw new Error("Workflow attempt must be a positive integer");
  }
  return Math.min(15 * 60_000, 5_000 * 2 ** Math.min(attempt - 1, 12));
}

function workflowStatus(value: string): WorkflowStatus {
  if (
    value === "queued" ||
    value === "running" ||
    value === "retry" ||
    value === "succeeded" ||
    value === "failed"
  ) {
    return value;
  }
  throw new Error(`Invalid workflow status: ${value}`);
}

function stringField(
  value: Readonly<Record<string, unknown>>,
  key: string,
): string {
  const field = value[key];
  if (typeof field !== "string" || field.length === 0) {
    throw new Error(`Workflow payload is missing ${key}`);
  }
  return field;
}

function optionalString(
  value: Readonly<Record<string, unknown>>,
  key: string,
): string | undefined {
  const field = value[key];
  return typeof field === "string" && field.length > 0 ? field : undefined;
}

function stripeInvoicePaymentIntentId(
  invoice: Readonly<Record<string, unknown>>,
): string | undefined {
  if (typeof invoice.payment_intent === "string") return invoice.payment_intent;
  const paymentsValue = invoice.payments as
    | { readonly data?: readonly Readonly<Record<string, unknown>>[] }
    | undefined;
  for (const invoicePayment of paymentsValue?.data ?? []) {
    const payment = invoicePayment.payment as
      Readonly<Record<string, unknown>> | string | undefined;
    if (typeof payment === "object") {
      const paymentIntent = payment.payment_intent;
      if (typeof paymentIntent === "string") return paymentIntent;
      if (
        typeof paymentIntent === "object" &&
        paymentIntent &&
        "id" in paymentIntent &&
        typeof paymentIntent.id === "string"
      ) {
        return paymentIntent.id;
      }
    }
  }
  return undefined;
}

function unixDate(value: unknown): Date | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? new Date(value * 1_000)
    : undefined;
}

export function stripeSubscriptionItemPriceId(
  item: Readonly<Record<string, unknown>>,
): string | undefined {
  const price = item.price as Readonly<Record<string, unknown>> | undefined;
  return typeof price?.id === "string"
    ? price.id
    : typeof item.price === "string"
      ? item.price
      : undefined;
}

function stripeSubscriptionItemQuantity(
  item: Readonly<Record<string, unknown>>,
): number {
  return typeof item.quantity === "number" &&
    Number.isSafeInteger(item.quantity)
    ? Math.max(0, item.quantity)
    : 0;
}

export function organizationVideoCapacityForSubscription(input: {
  readonly status: string;
  readonly uploadPackQuantity: number;
  readonly livePackQuantity: number;
  readonly payAsYouGo: boolean;
}): {
  readonly uploadAddonSeconds: number;
  readonly liveAddonSeconds: number;
  readonly payAsYouGo: boolean;
} {
  if (!organizationSubscriptionIsActive(input.status)) {
    return {
      uploadAddonSeconds: 0,
      liveAddonSeconds: 0,
      payAsYouGo: false,
    };
  }
  return {
    uploadAddonSeconds:
      input.uploadPackQuantity *
      ORGANIZATION_VIDEO_ADD_ONS.upload.hours *
      60 *
      60,
    liveAddonSeconds:
      input.livePackQuantity * ORGANIZATION_VIDEO_ADD_ONS.live.hours * 60 * 60,
    payAsYouGo: input.payAsYouGo,
  };
}

async function synchronizeOrganizationSubscription(input: {
  readonly object: Readonly<Record<string, unknown>>;
  readonly occurredAt: Date;
  readonly traceId: string;
}): Promise<void> {
  const database = getDatabase();
  const metadata = input.object.metadata as
    Readonly<Record<string, unknown>> | undefined;
  const subscriptionId = optionalString(input.object, "id");
  if (!subscriptionId) {
    throw new Error("Stripe organization subscription is missing its id");
  }
  const existing = await database.query.organizations.findFirst({
    where: eq(organizations.stripeSubscriptionId, subscriptionId),
  });
  const organizationId =
    typeof metadata?.dunaOrganizationId === "string"
      ? metadata.dunaOrganizationId
      : existing?.id;
  if (!organizationId) {
    throw new Error(
      "Stripe subscription is missing Duna organization metadata",
    );
  }
  const organization =
    existing ??
    (await database.query.organizations.findFirst({
      where: eq(organizations.id, organizationId),
    }));
  if (!organization) throw new Error("Duna organization was not found");
  if (
    organization.stripeSubscriptionId &&
    organization.stripeSubscriptionId !== subscriptionId &&
    !["canceled", "cancelled", "incomplete_expired"].includes(
      organization.stripeSubscriptionStatus ?? "",
    )
  ) {
    throw new Error("Duna organization is bound to another subscription");
  }
  const items = input.object.items as
    | {
        readonly data?: readonly Readonly<Record<string, unknown>>[];
      }
    | undefined;
  const subscriptionItems = items?.data ?? [];
  const mappedPlan = subscriptionItems
    .map(stripeSubscriptionItemPriceId)
    .flatMap((priceId) =>
      priceId ? [organizationPlanForPriceId(priceId)] : [],
    )
    .find(Boolean);
  const metadataPlan =
    typeof metadata?.dunaPlan === "string" &&
    isOrganizationPlanId(metadata.dunaPlan) &&
    metadata.dunaPlan !== "coach"
      ? metadata.dunaPlan
      : undefined;
  const selectedPlan = mappedPlan?.plan ?? metadataPlan;
  if (!selectedPlan) {
    throw new Error(
      "Stripe subscription price is not mapped to a Duna HQ plan",
    );
  }
  const selectedItem = subscriptionItems.find(
    (item) =>
      organizationPlanForPriceId(stripeSubscriptionItemPriceId(item) ?? "")
        ?.plan === selectedPlan,
  );
  const videoItems = subscriptionItems.map((item) => ({
    kind: organizationVideoPriceKindForPriceId(
      stripeSubscriptionItemPriceId(item) ?? "",
    ),
    quantity: stripeSubscriptionItemQuantity(item),
  }));
  const uploadPackQuantity = videoItems
    .filter((item) => item.kind === "upload-pack")
    .reduce((sum, item) => sum + item.quantity, 0);
  const livePackQuantity = videoItems
    .filter((item) => item.kind === "live-pack")
    .reduce((sum, item) => sum + item.quantity, 0);
  const payAsYouGo =
    videoItems.some((item) => item.kind === "upload-payg") &&
    videoItems.some((item) => item.kind === "live-payg");
  const customer = input.object.customer;
  const customerId =
    typeof customer === "string"
      ? customer
      : customer && typeof customer === "object" && "id" in customer
        ? String(customer.id)
        : organization.stripeBillingCustomerId;
  const status = optionalString(input.object, "status") ?? "unknown";
  const videoCapacity = organizationVideoCapacityForSubscription({
    status,
    uploadPackQuantity,
    livePackQuantity,
    payAsYouGo,
  });
  const currentPeriodStartsAt =
    unixDate(input.object.current_period_start) ??
    unixDate(selectedItem?.current_period_start);
  const currentPeriodEndsAt =
    unixDate(input.object.current_period_end) ??
    unixDate(selectedItem?.current_period_end);
  await database.batch([
    database
      .update(organizations)
      .set({
        plan: selectedPlan,
        stripeBillingCustomerId: customerId,
        stripeSubscriptionId: subscriptionId,
        stripeSubscriptionStatus: status,
        planBillingInterval:
          mappedPlan?.interval ?? organization.planBillingInterval,
        planCurrentPeriodStartsAt: currentPeriodStartsAt,
        planCurrentPeriodEndsAt: currentPeriodEndsAt,
        planCancelAtPeriodEnd: input.object.cancel_at_period_end === true,
        videoUploadAddonSeconds: videoCapacity.uploadAddonSeconds,
        videoLiveAddonSeconds: videoCapacity.liveAddonSeconds,
        videoPaygEnabled: videoCapacity.payAsYouGo,
        stripeFeeMetadataStatus: organization.stripeAccountId
          ? "pending"
          : "not-connected",
        stripeFeeMetadataSyncedAt: null,
        updatedAt: input.occurredAt,
      })
      .where(eq(organizations.id, organization.id)),
    database.insert(auditLog).values({
      organizationId: organization.id,
      actorType: "system",
      action: "organization.plan_synchronized",
      entityType: "organization",
      entityId: organization.id,
      reason: `Stripe synchronized the ${selectedPlan} organization plan as ${status}.`,
      traceId: input.traceId,
      createdAt: input.occurredAt,
    }),
  ]);
  await synchronizeOrganizationFeeMetadata({
    organizationId: organization.id,
    now: input.occurredAt,
  });
}

async function synchronizeSubscription(input: {
  readonly object: Readonly<Record<string, unknown>>;
  readonly occurredAt: Date;
  readonly traceId: string;
}): Promise<void> {
  const metadata = input.object.metadata as
    Readonly<Record<string, unknown>> | undefined;
  const subscriptionId = optionalString(input.object, "id");
  const organization = subscriptionId
    ? await getDatabase().query.organizations.findFirst({
        where: eq(organizations.stripeSubscriptionId, subscriptionId),
      })
    : undefined;
  if (metadata?.product === "duna-hq" || organization) {
    await synchronizeOrganizationSubscription(input);
    return;
  }
  await synchronizeMembership(input);
}

async function synchronizeMembership(input: {
  readonly object: Readonly<Record<string, unknown>>;
  readonly occurredAt: Date;
  readonly traceId: string;
}): Promise<void> {
  const database = getDatabase();
  const metadata = input.object.metadata as
    Readonly<Record<string, unknown>> | undefined;
  const personId =
    typeof metadata?.dunaPersonId === "string"
      ? metadata.dunaPersonId
      : undefined;
  const subscriptionId = optionalString(input.object, "id");
  if (!personId || !subscriptionId) {
    throw new Error("Stripe subscription is missing Duna membership metadata");
  }
  const items = input.object.items as
    | {
        readonly data?: readonly Readonly<Record<string, unknown>>[];
      }
    | undefined;
  const subscriptionItems = items?.data ?? [];
  const priceIds = subscriptionItems
    .map(stripeSubscriptionItemPriceId)
    .filter((priceId): priceId is string => Boolean(priceId));
  if (priceIds.length === 0) {
    throw new Error("Stripe subscription price is missing");
  }
  const tier = await database.query.membershipTiers.findFirst({
    where: inArray(membershipTiers.stripePriceId, priceIds),
  });
  if (!tier) {
    throw new Error("Stripe subscription price is not mapped to a Duna tier");
  }
  const priceId = tier.stripePriceId;
  if (!priceId) {
    throw new Error("Duna membership tier is missing its Stripe price");
  }
  const membershipItem = subscriptionItems.find(
    (item) => stripeSubscriptionItemPriceId(item) === priceId,
  );
  const pauseCollection = input.object.pause_collection as
    Readonly<Record<string, unknown>> | null | undefined;
  const currentPeriodStartsAt =
    unixDate(input.object.current_period_start) ??
    unixDate(membershipItem?.current_period_start);
  const currentPeriodEndsAt =
    unixDate(input.object.current_period_end) ??
    unixDate(membershipItem?.current_period_end);
  const pausedUntil = unixDate(pauseCollection?.resumes_at);
  const status = optionalString(input.object, "status") ?? "unknown";
  const cancelAtPeriodEnd = input.object.cancel_at_period_end === true;
  const catalogOrderId =
    typeof metadata?.dunaOrderId === "string"
      ? metadata.dunaOrderId
      : undefined;
  const policyAcceptance = catalogOrderId
    ? await database.query.membershipPolicyAcceptances.findFirst({
        where: eq(membershipPolicyAcceptances.orderId, catalogOrderId),
      })
    : undefined;
  const policy = policyAcceptance?.policySnapshot as
    MembershipSubscriptionPolicy | undefined;
  const trialEndsAt = unixDate(input.object.trial_end);
  const existing = await database.query.memberships.findFirst({
    where: eq(memberships.stripeSubscriptionId, subscriptionId),
  });
  const membershipId = existing?.id ?? crypto.randomUUID();
  if (existing && existing.personId !== personId) {
    throw new Error("Stripe subscription is bound to a different Duna person");
  }
  if (existing) {
    await database
      .update(memberships)
      .set({
        tierId: tier.id,
        status,
        currentPeriodStartsAt,
        currentPeriodEndsAt,
        pausedUntil,
        cancelAtPeriodEnd,
        subscriptionPolicySnapshot:
          policy ?? existing.subscriptionPolicySnapshot,
        trialEndsAt,
        updatedAt: input.occurredAt,
      })
      .where(eq(memberships.id, existing.id));
  } else {
    await database.insert(memberships).values({
      id: membershipId,
      personId,
      tierId: tier.id,
      status,
      stripeSubscriptionId: subscriptionId,
      currentPeriodStartsAt,
      currentPeriodEndsAt,
      pausedUntil,
      cancelAtPeriodEnd,
      subscriptionPolicySnapshot: policy,
      trialEndsAt,
      createdAt: input.occurredAt,
      updatedAt: input.occurredAt,
    });
  }
  if (policy?.initialTermMonths) {
    const schedule = await ensureMembershipSubscriptionSchedule({
      subscriptionId,
      policy,
      idempotencyKey: `membership-schedule:${subscriptionId}:${policy.version}`,
    });
    await database
      .update(memberships)
      .set({
        stripeSubscriptionScheduleId: schedule.scheduleId,
        initialTermEndsAt: schedule.initialTermEndsAt,
        updatedAt: input.occurredAt,
      })
      .where(eq(memberships.stripeSubscriptionId, subscriptionId));
  }
  if (policyAcceptance) {
    await database
      .insert(workflowJobs)
      .values({
        kind: "membership.policy-acknowledgment",
        idempotencyKey: `membership-policy-acknowledgment:${policyAcceptance.id}`,
        payload: { acceptanceId: policyAcceptance.id },
        availableAt: input.occurredAt,
        traceId: input.traceId,
        createdAt: input.occurredAt,
        updatedAt: input.occurredAt,
      })
      .onConflictDoNothing();
  }
  const reminderTarget = trialEndsAt ?? currentPeriodEndsAt;
  if (
    policy &&
    reminderTarget &&
    policy.renewalBehavior === "automatic" &&
    !cancelAtPeriodEnd
  ) {
    const reminderDays = trialEndsAt
      ? policy.trialDays > 31
        ? Math.min(21, Math.max(3, policy.renewalReminderDays))
        : policy.renewalReminderDays
      : tier.interval === "year" || (policy.initialTermMonths ?? 0) >= 12
        ? Math.min(45, Math.max(15, policy.renewalReminderDays))
        : policy.renewalReminderDays;
    const availableAt = new Date(
      Math.max(
        input.occurredAt.getTime(),
        reminderTarget.getTime() - reminderDays * 86_400_000,
      ),
    );
    await database
      .insert(workflowJobs)
      .values({
        kind: "membership.renewal-reminder",
        idempotencyKey: `membership:${subscriptionId}:renewal:${reminderTarget.toISOString()}`,
        payload: {
          membershipId,
          subscriptionId,
          targetAt: reminderTarget.toISOString(),
          policyVersion: policy.version,
        },
        availableAt,
        traceId: input.traceId,
        createdAt: input.occurredAt,
        updatedAt: input.occurredAt,
      })
      .onConflictDoNothing();
  }
  if (catalogOrderId && status === "trialing") {
    // A free trial charges nothing, so no payment event will ever settle
    // its order. The trial starting is what settles it.
    const trialOrder = await database.query.orders.findFirst({
      where: eq(orders.id, catalogOrderId),
    });
    if (trialOrder?.status === "pending") {
      await projectSubscriptionOrderPaid({
        orderId: catalogOrderId,
        subscriptionId,
        trialStarted: true,
        occurredAt: input.occurredAt,
        traceId: input.traceId,
      });
    }
  }
  if (catalogOrderId) {
    const catalogPrice = await database.query.catalogPrices.findFirst({
      where: eq(catalogPrices.stripePriceId, priceId),
    });
    if (catalogPrice) {
      await database
        .update(catalogFulfillments)
        .set({
          status:
            status === "active" || status === "trialing"
              ? "fulfilled"
              : "pending",
          fulfilledAt:
            status === "active" || status === "trialing"
              ? input.occurredAt
              : null,
          updatedAt: input.occurredAt,
        })
        .where(
          and(
            eq(catalogFulfillments.orderId, catalogOrderId),
            eq(catalogFulfillments.catalogItemId, catalogPrice.catalogItemId),
          ),
        );
    }
  }
  if (!tier.organizationId) {
    // Web Premium that can bill while the App Store is paid: cancel the web
    // one (F9). Does nothing unless both are true.
    await queuePremiumDoubleBillingCheck({
      personId,
      now: input.occurredAt,
      traceId: input.traceId,
    });
  }
  await database.insert(auditLog).values({
    actorType: "system",
    action: "membership.synchronized",
    entityType: "membership",
    entityId: membershipId,
    reason: `Stripe subscription state synchronized as ${status}.`,
    traceId: input.traceId,
    createdAt: input.occurredAt,
  });
}

async function sendMembershipRenewalReminder(
  payload: Readonly<Record<string, unknown>>,
  now: Date,
): Promise<void> {
  const membershipId = stringField(payload, "membershipId");
  const targetAt = stringField(payload, "targetAt");
  const database = getDatabase();
  const row = (
    await database
      .select({
        membership: memberships,
        tier: membershipTiers,
        organization: organizations,
        person: people,
      })
      .from(memberships)
      .innerJoin(membershipTiers, eq(memberships.tierId, membershipTiers.id))
      .innerJoin(
        organizations,
        eq(membershipTiers.organizationId, organizations.id),
      )
      .innerJoin(people, eq(memberships.personId, people.id))
      .where(eq(memberships.id, membershipId))
      .limit(1)
  )[0];
  if (
    !row ||
    !row.person.email ||
    row.membership.cancelAtPeriodEnd ||
    !["active", "trialing"].includes(row.membership.status)
  ) {
    return;
  }
  const currentTarget =
    row.membership.trialEndsAt ?? row.membership.currentPeriodEndsAt;
  if (!currentTarget || currentTarget.toISOString() !== targetAt) return;
  const formatted = new Intl.DateTimeFormat("en-US", {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(currentTarget);
  const amount = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: row.tier.currency,
  }).format(row.tier.priceMinor / 100);
  const result = await sendTransactionalEmail({
    organizationId: row.organization.id,
    personId: row.person.id,
    to: row.person.email,
    subject: `${row.organization.name} membership renewal reminder`,
    text: `${row.tier.name} is scheduled to renew on ${formatted} for ${amount}. You can review the accepted policy or cancel online in Duna before renewal.`,
    idempotencyKey: `membership-renewal:${membershipId}:${targetAt}`,
  });
  if (result.skipped) return;
  if (!result.sent) {
    throw new Error(
      result.reason ?? "Membership renewal reminder could not be delivered.",
    );
  }
  await database.insert(auditLog).values({
    organizationId: row.organization.id,
    actorType: "system",
    action: "membership.renewal_reminder_sent",
    entityType: "membership",
    entityId: membershipId,
    reason: `Transactional renewal reminder sent for ${targetAt}.`,
    traceId:
      result.messageId ?? `membership-renewal:${membershipId}:${targetAt}`,
    createdAt: now,
  });
}

async function sendMembershipPolicyAcknowledgment(
  payload: Readonly<Record<string, unknown>>,
  now: Date,
): Promise<void> {
  const acceptanceId = stringField(payload, "acceptanceId");
  const database = getDatabase();
  const row = (
    await database
      .select({
        acceptance: membershipPolicyAcceptances,
        itemTitle: catalogItems.title,
        organizationName: organizations.name,
        email: people.email,
      })
      .from(membershipPolicyAcceptances)
      .innerJoin(
        catalogItems,
        eq(membershipPolicyAcceptances.catalogItemId, catalogItems.id),
      )
      .innerJoin(
        organizations,
        eq(membershipPolicyAcceptances.organizationId, organizations.id),
      )
      .innerJoin(people, eq(membershipPolicyAcceptances.personId, people.id))
      .where(eq(membershipPolicyAcceptances.id, acceptanceId))
      .limit(1)
  )[0];
  if (!row?.email) return;
  const result = await sendTransactionalEmail({
    organizationId: row.acceptance.organizationId,
    personId: row.acceptance.personId,
    to: row.email,
    subject: `${row.organizationName} membership confirmation`,
    text: `${row.itemTitle}\n\nTerms you accepted:\n${row.acceptance.disclosureText}\n\nManage or cancel online: https://duna.coach/app/wallet#memberships\n\nPolicy version: ${row.acceptance.policyVersion}\nAccepted: ${row.acceptance.acceptedAt.toISOString()}`,
    idempotencyKey: `membership-policy-acknowledgment:${acceptanceId}`,
  });
  if (result.skipped) return;
  if (!result.sent) {
    throw new Error(
      result.reason ?? "Membership confirmation could not be delivered.",
    );
  }
  await database.insert(auditLog).values({
    organizationId: row.acceptance.organizationId,
    actorType: "system",
    action: "membership.policy_acknowledgment_sent",
    entityType: "membership-policy-acceptance",
    entityId: row.acceptance.id,
    reason: "Retainable membership terms and online cancellation link sent.",
    traceId: result.messageId ?? `membership-policy:${acceptanceId}`,
    createdAt: now,
  });
}

async function markMembershipPaymentFailed(input: {
  readonly object: Readonly<Record<string, unknown>>;
  readonly occurredAt: Date;
  readonly traceId: string;
}): Promise<void> {
  const subscriptionField = input.object.subscription;
  const parent = input.object.parent as
    | {
        readonly subscription_details?: Readonly<Record<string, unknown>>;
      }
    | undefined;
  const subscriptionId =
    typeof subscriptionField === "string"
      ? subscriptionField
      : typeof parent?.subscription_details?.subscription === "string"
        ? parent.subscription_details.subscription
        : undefined;
  if (!subscriptionId) {
    throw new Error("Failed Stripe invoice is missing its subscription");
  }
  const database = getDatabase();
  const organization = await database.query.organizations.findFirst({
    where: eq(organizations.stripeSubscriptionId, subscriptionId),
  });
  if (organization) {
    await database.batch([
      database
        .update(organizations)
        .set({
          stripeSubscriptionStatus: "past_due",
          stripeFeeMetadataStatus: organization.stripeAccountId
            ? "pending"
            : "not-connected",
          stripeFeeMetadataSyncedAt: null,
          updatedAt: input.occurredAt,
        })
        .where(eq(organizations.id, organization.id)),
      database.insert(auditLog).values({
        organizationId: organization.id,
        actorType: "system",
        action: "organization.plan_payment_failed",
        entityType: "organization",
        entityId: organization.id,
        reason:
          "Stripe reported a failed Duna HQ invoice; Free-plan transaction pricing is effective until billing recovers.",
        traceId: input.traceId,
        createdAt: input.occurredAt,
      }),
    ]);
    await synchronizeOrganizationFeeMetadata({
      organizationId: organization.id,
      now: input.occurredAt,
    });
    return;
  }
  const installmentSchedule =
    await findPaymentScheduleBySubscription(subscriptionId);
  if (installmentSchedule) {
    const invoiceId = optionalString(input.object, "id") ?? input.traceId;
    const lastPaymentError = input.object.last_payment_error as
      Readonly<Record<string, unknown>> | undefined;
    await markInstallmentFailed({
      stripeSubscriptionId: subscriptionId,
      stripeInvoiceId: invoiceId,
      message: optionalString(lastPaymentError ?? {}, "message"),
      now: input.occurredAt,
    });
    await database.insert(auditLog).values({
      organizationId: installmentSchedule.organizationId,
      actorType: "system",
      action: "catalog.installment_payment_failed",
      entityType: "payment-schedule",
      entityId: installmentSchedule.id,
      reason: "Stripe reported a failed scheduled catalog payment.",
      traceId: input.traceId,
      createdAt: input.occurredAt,
    });
    return;
  }
  const membership = await database.query.memberships.findFirst({
    where: eq(memberships.stripeSubscriptionId, subscriptionId),
  });
  if (!membership) {
    throw new Error("Failed Stripe invoice membership was not found");
  }
  const tier = await database.query.membershipTiers.findFirst({
    where: eq(membershipTiers.id, membership.tierId),
  });
  const invoiceId = optionalString(input.object, "id") ?? input.traceId;
  await database.batch([
    database
      .update(memberships)
      .set({ status: "past_due", updatedAt: input.occurredAt })
      .where(eq(memberships.id, membership.id)),
    database.insert(auditLog).values({
      actorType: "system",
      action: "membership.payment_failed",
      entityType: "membership",
      entityId: membership.id,
      reason: "Stripe reported a failed membership invoice.",
      traceId: input.traceId,
      createdAt: input.occurredAt,
    }),
    ...(tier?.organizationId
      ? [
          database
            .insert(membershipInvoiceTransactions)
            .values({
              membershipId: membership.id,
              organizationId: tier.organizationId,
              personId: membership.personId,
              stripeSubscriptionId: subscriptionId,
              stripeInvoiceId: invoiceId,
              amountPaidMinor: 0,
              taxAmountMinor: 0,
              currency:
                typeof input.object.currency === "string"
                  ? input.object.currency.toUpperCase()
                  : tier.currency,
              status: "failed",
              createdAt: input.occurredAt,
              updatedAt: input.occurredAt,
            })
            .onConflictDoUpdate({
              target: membershipInvoiceTransactions.stripeInvoiceId,
              set: { status: "failed", updatedAt: input.occurredAt },
            }),
        ]
      : []),
  ]);
}

async function applyCatalogInstallmentInvoice(input: {
  readonly object: Readonly<Record<string, unknown>>;
  readonly stripeSubscriptionId: string;
  readonly occurredAt: Date;
  readonly traceId: string;
}): Promise<boolean> {
  const schedule = await findPaymentScheduleBySubscription(
    input.stripeSubscriptionId,
  );
  if (!schedule) return false;
  const invoiceId = optionalString(input.object, "id") ?? input.traceId;
  const hydratedInvoice = stripeInvoicePaymentIntentId(input.object)
    ? input.object
    : ((await getStripeClient().invoices.retrieve(invoiceId, {
        expand: ["payments.data.payment.payment_intent"],
      })) as unknown as Readonly<Record<string, unknown>>);
  const amountPaidMinor =
    typeof hydratedInvoice.amount_paid === "number"
      ? hydratedInvoice.amount_paid
      : 0;
  if (!Number.isSafeInteger(amountPaidMinor) || amountPaidMinor <= 0) {
    throw new Error("Paid installment invoice has no captured amount");
  }
  const database = getDatabase();
  const order = await database.query.orders.findFirst({
    where: eq(orders.id, schedule.orderId),
  });
  if (!order?.organizationId) {
    throw new Error("Installment order was not found");
  }
  const paymentIntentId = stripeInvoicePaymentIntentId(hydratedInvoice);
  const existing = await database.query.payments.findFirst({
    where: eq(payments.stripeInvoiceId, invoiceId),
  });
  const paymentId = existing?.id ?? crypto.randomUUID();
  if (!existing) {
    await database.insert(payments).values({
      id: paymentId,
      orderId: order.id,
      method: "stripe-installment",
      amountMinor: amountPaidMinor,
      currency:
        typeof hydratedInvoice.currency === "string"
          ? hydratedInvoice.currency.toUpperCase()
          : order.currency,
      stripeInvoiceId: invoiceId,
      stripeSubscriptionId: input.stripeSubscriptionId,
      stripePaymentIntentId: paymentIntentId,
      status: "succeeded",
      createdAt: input.occurredAt,
      updatedAt: input.occurredAt,
    });
  }
  const installmentId = await recordInstallmentPayment({
    scheduleId: schedule.id,
    paymentId,
    amountMinor: amountPaidMinor,
    stripeInvoiceId: invoiceId,
    stripePaymentIntentId: paymentIntentId,
    now: input.occurredAt,
  });
  const organization = await database.query.organizations.findFirst({
    where: eq(organizations.id, order.organizationId),
  });
  const lineage =
    paymentIntentId && organization?.stripeAccountId
      ? await retrieveStripePaymentLineage({
          paymentIntentId,
          connectedAccountId: organization.stripeAccountId,
        })
      : undefined;
  if (lineage) {
    await recordStripePaymentLineage({
      organizationId: order.organizationId,
      orderId: order.id,
      paymentId,
      lineage,
      now: input.occurredAt,
    });
  }
  await recordPaymentFundSchedule({
    orderId: order.id,
    paymentId,
    installmentId,
    lineage,
    now: input.occurredAt,
  });
  if (lineage) {
    const payment = await database.query.payments.findFirst({
      where: eq(payments.id, paymentId),
    });
    if (payment) {
      await postReconciledPaymentJournal({
        order,
        payment,
        lineage,
        now: input.occurredAt,
      });
    }
  }
  await database.insert(auditLog).values({
    organizationId: order.organizationId,
    actorType: "system",
    action: "catalog.installment_payment_succeeded",
    entityType: "payment-schedule",
    entityId: schedule.id,
    reason: `Stripe captured installment ${invoiceId}.`,
    traceId: input.traceId,
    createdAt: input.occurredAt,
  });
  return true;
}

async function applyMembershipCycleBenefits(input: {
  readonly object: Readonly<Record<string, unknown>>;
  readonly occurredAt: Date;
  readonly traceId: string;
}): Promise<void> {
  const subscriptionField = input.object.subscription;
  const parent = input.object.parent as
    | {
        readonly subscription_details?: Readonly<Record<string, unknown>>;
      }
    | undefined;
  const subscriptionId =
    typeof subscriptionField === "string"
      ? subscriptionField
      : typeof parent?.subscription_details?.subscription === "string"
        ? parent.subscription_details.subscription
        : undefined;
  if (!subscriptionId) {
    throw new Error("Paid membership invoice is missing its subscription");
  }
  const database = getDatabase();
  const organization = await database.query.organizations.findFirst({
    where: eq(organizations.stripeSubscriptionId, subscriptionId),
  });
  if (organization) {
    const recovered = ["past_due", "unpaid", "incomplete"].includes(
      organization.stripeSubscriptionStatus ?? "",
    );
    if (recovered) {
      await database
        .update(organizations)
        .set({
          stripeSubscriptionStatus: "active",
          stripeFeeMetadataStatus: organization.stripeAccountId
            ? "pending"
            : "not-connected",
          stripeFeeMetadataSyncedAt: null,
          updatedAt: input.occurredAt,
        })
        .where(eq(organizations.id, organization.id));
    }
    await database.insert(auditLog).values({
      organizationId: organization.id,
      actorType: "system",
      action: "organization.plan_payment_succeeded",
      entityType: "organization",
      entityId: organization.id,
      reason: recovered
        ? "Stripe reported a paid Duna HQ invoice and restored paid-plan economics."
        : "Stripe reported a paid Duna HQ subscription invoice.",
      traceId: input.traceId,
      createdAt: input.occurredAt,
    });
    if (recovered) {
      await synchronizeOrganizationFeeMetadata({
        organizationId: organization.id,
        now: input.occurredAt,
      });
    }
    return;
  }
  if (
    await applyCatalogInstallmentInvoice({
      object: input.object,
      stripeSubscriptionId: subscriptionId,
      occurredAt: input.occurredAt,
      traceId: input.traceId,
    })
  ) {
    return;
  }
  const membership = await database.query.memberships.findFirst({
    where: eq(memberships.stripeSubscriptionId, subscriptionId),
  });
  if (!membership) {
    // Stripe does not guarantee event ordering. Retrying allows the
    // subscription projection to land before cycle benefits are granted.
    throw new Error(
      "Membership is not synchronized yet; retrying cycle benefits",
    );
  }
  const tier = await database.query.membershipTiers.findFirst({
    where: eq(membershipTiers.id, membership.tierId),
  });
  if (!tier?.organizationId || !tier.stripePriceId) {
    return;
  }
  const catalogPrice = await database.query.catalogPrices.findFirst({
    where: eq(catalogPrices.stripePriceId, tier.stripePriceId),
  });
  if (!catalogPrice) return;
  const invoiceId = optionalString(input.object, "id") ?? input.traceId;
  const amountPaidMinor =
    typeof input.object.amount_paid === "number" ? input.object.amount_paid : 0;
  const currency =
    typeof input.object.currency === "string"
      ? input.object.currency.toUpperCase()
      : tier.currency;
  const taxRows = Array.isArray(input.object.total_taxes)
    ? input.object.total_taxes
    : Array.isArray(input.object.total_tax_amounts)
      ? input.object.total_tax_amounts
      : [];
  const taxAmountMinor = taxRows.reduce(
    (total, row) =>
      total +
      (row &&
      typeof row === "object" &&
      "amount" in row &&
      typeof row.amount === "number"
        ? row.amount
        : 0),
    0,
  );
  const paidInvoicePayment = (
    await getStripeClient().invoicePayments.list({
      invoice: invoiceId,
      status: "paid",
      limit: 10,
    })
  ).data.find((payment) => payment.payment.type === "payment_intent");
  const paymentIntentId =
    typeof paidInvoicePayment?.payment.payment_intent === "string"
      ? paidInvoicePayment.payment.payment_intent
      : paidInvoicePayment?.payment.payment_intent?.id;
  const taxTransferReversalId =
    taxAmountMinor > 0 && paymentIntentId
      ? await withholdDestinationChargeTax({
          paymentIntentId,
          taxAmountMinor,
          orderId: `membership-invoice:${invoiceId}`,
          idempotencyKey: `membership-invoice:${invoiceId}:tax-withholding`,
        })
      : undefined;
  const subscriptionDetails = parent?.subscription_details;
  const subscriptionMetadata = subscriptionDetails?.metadata as
    Readonly<Record<string, unknown>> | undefined;
  const originalOrderId =
    typeof subscriptionMetadata?.dunaOrderId === "string"
      ? subscriptionMetadata.dunaOrderId
      : undefined;
  const originalOrder = originalOrderId
    ? await database.query.orders.findFirst({
        where: eq(orders.id, originalOrderId),
      })
    : undefined;
  const renewalOrder = paymentIntentId
    ? await database.query.orders.findFirst({
        where: eq(orders.stripePaymentIntentId, paymentIntentId),
      })
    : undefined;
  const orderId = originalOrder?.id ?? renewalOrder?.id ?? crypto.randomUUID();
  const applicationFeeMinor = Number(
    subscriptionMetadata?.dunaApplicationFeeMinor ?? 0,
  );
  if (
    paymentIntentId &&
    Number.isSafeInteger(applicationFeeMinor) &&
    applicationFeeMinor > 0
  ) {
    await withholdDestinationChargePlatformFee({
      paymentIntentId,
      amountMinor: applicationFeeMinor,
      invoiceId,
      idempotencyKey: `membership-invoice:${invoiceId}:platform-fee`,
    });
  }
  if (originalOrder || renewalOrder) {
    await database
      .update(orders)
      .set({
        status: "paid",
        taxTotalMinor: taxAmountMinor,
        totalMinor: amountPaidMinor,
        stripePaymentIntentId:
          paymentIntentId ??
          originalOrder?.stripePaymentIntentId ??
          renewalOrder?.stripePaymentIntentId,
        updatedAt: input.occurredAt,
      })
      .where(eq(orders.id, orderId));
  } else {
    await database.batch([
      database.insert(orders).values({
        id: orderId,
        organizationId: tier.organizationId,
        buyerPersonId: membership.personId,
        status: "paid",
        currency,
        subtotalMinor: Math.max(0, amountPaidMinor - taxAmountMinor),
        feeTotalMinor: 0,
        taxTotalMinor: taxAmountMinor,
        totalMinor: amountPaidMinor,
        stripePaymentIntentId: paymentIntentId,
        idempotencyKey: `stripe-membership-invoice:${invoiceId}`,
        createdAt: input.occurredAt,
        updatedAt: input.occurredAt,
      }),
      database.insert(orderItems).values({
        orderId,
        kind: "catalog-plan",
        referenceId: catalogPrice.catalogVariantId,
        description: `${tier.name} renewal`,
        quantity: 1,
        unitAmountMinor: Math.max(0, amountPaidMinor - taxAmountMinor),
        totalAmountMinor: Math.max(0, amountPaidMinor - taxAmountMinor),
      }),
    ]);
  }
  const existingPayment = await database.query.payments.findFirst({
    where: eq(payments.orderId, orderId),
  });
  if (!existingPayment) {
    await database.insert(payments).values({
      orderId,
      method: "stripe-subscription-invoice",
      amountMinor: amountPaidMinor,
      currency,
      status: "succeeded",
      createdAt: input.occurredAt,
      updatedAt: input.occurredAt,
    });
  }
  if (applicationFeeMinor > 0) {
    await database
      .insert(appliedFees)
      .values({
        orderId,
        ruleId: `stripe-subscription-application-fee:${invoiceId}`,
        payer: "operator",
        amountMinor: applicationFeeMinor,
        currency,
        ruleInputs: { stripeInvoiceId: invoiceId },
      })
      .onConflictDoNothing();
  }
  await database
    .insert(membershipInvoiceTransactions)
    .values({
      membershipId: membership.id,
      organizationId: tier.organizationId,
      personId: membership.personId,
      stripeSubscriptionId: subscriptionId,
      stripeInvoiceId: invoiceId,
      stripePaymentIntentId: paymentIntentId,
      stripeTaxTransactionId:
        typeof input.object.tax === "string" ? input.object.tax : undefined,
      stripeTaxTransferReversalId: taxTransferReversalId,
      amountPaidMinor,
      taxAmountMinor,
      currency,
      status: "paid",
      paidAt: input.occurredAt,
      createdAt: input.occurredAt,
      updatedAt: input.occurredAt,
    })
    .onConflictDoUpdate({
      target: membershipInvoiceTransactions.stripeInvoiceId,
      set: {
        stripePaymentIntentId: paymentIntentId,
        stripeTaxTransferReversalId: taxTransferReversalId,
        amountPaidMinor,
        taxAmountMinor,
        currency,
        status: "paid",
        paidAt: input.occurredAt,
        updatedAt: input.occurredAt,
      },
    });
  const acceptedPolicy = membership.subscriptionPolicySnapshot as
    MembershipSubscriptionPolicy | undefined;
  await recordPaymentFundSchedule({
    orderId,
    policyOverride: acceptedPolicy
      ? acceptedPolicy.refundBehavior === "none"
        ? {
            mode: "non-refundable",
            name: "Membership · non-refundable",
            version: 1,
          }
        : acceptedPolicy.refundBehavior === "prorated"
          ? {
              mode: "refundable",
              refundBeforeMinutes: 0,
              releaseAt: membership.currentPeriodEndsAt ?? undefined,
              name: "Membership · prorated through period end",
              version: 1,
            }
          : {
              mode: "refundable",
              refundBeforeMinutes:
                (acceptedPolicy.refundWindowDays ?? 7) * 24 * 60,
              name: `Membership · ${acceptedPolicy.refundWindowDays ?? 7}-day refund window`,
              version: 1,
            }
      : undefined,
    now: input.occurredAt,
  });
  const entitlement = await database.query.catalogEntitlements.findFirst({
    where: and(
      eq(catalogEntitlements.planCatalogItemId, catalogPrice.catalogItemId),
      eq(catalogEntitlements.kind, "credit-grant"),
    ),
  });
  if (!entitlement?.quantity) return;
  const person = await database.query.people.findFirst({
    where: eq(people.id, membership.personId),
  });
  await issueOrganizationCredits({
    actor: {
      personId: membership.personId,
      displayName: person?.displayName ?? "Duna member",
      roles: ["player"],
      organizationId: tier.organizationId,
      scopes: ["wallet:write"],
      ageBand: "adult",
      isDemo: false,
    },
    personId: membership.personId,
    credits:
      entitlement.quantity *
      membershipEntitlementMultiplier(
        catalogPrice.recurringInterval,
        catalogPrice.recurringIntervalCount ?? 1,
      ),
    expiresAt: membership.currentPeriodEndsAt ?? undefined,
    valueMinor: 0,
    currency: tier.currency,
    valueSource: "membership-benefit",
    reason: `Membership cycle credits issued for invoice ${invoiceId}.`,
    requestId: `membership-invoice:${invoiceId}:credits`,
    now: input.occurredAt,
  });
}

async function synchronizeConnectAccount(input: {
  readonly object: Readonly<Record<string, unknown>>;
  readonly occurredAt: Date;
  readonly traceId: string;
}): Promise<void> {
  const accountId = optionalString(input.object, "id");
  if (!accountId) throw new Error("Stripe account update is missing its id");
  const metadata = input.object.metadata as
    Readonly<Record<string, unknown>> | undefined;
  const metadataOrganizationId =
    typeof metadata?.dunaEntityId === "string"
      ? metadata.dunaEntityId
      : undefined;
  const database = getDatabase();
  const organization =
    (await database.query.organizations.findFirst({
      where: eq(organizations.stripeAccountId, accountId),
    })) ??
    (metadataOrganizationId
      ? await database.query.organizations.findFirst({
          where: eq(organizations.id, metadataOrganizationId),
        })
      : undefined);
  if (!organization) {
    throw new Error("Stripe account is not mapped to a Duna organization");
  }
  if (
    organization.stripeAccountId &&
    organization.stripeAccountId !== accountId
  ) {
    throw new Error("Stripe account metadata conflicts with the Duna mapping");
  }
  const transfersEnabled = connectAccountTransfersReady(input.object);
  const chargesEnabled = connectAccountMoneyReady(input.object);
  const accountType =
    optionalString(input.object, "type") ??
    (transfersEnabled ? "v2-recipient" : "connected");
  await database.batch([
    database
      .update(organizations)
      .set({
        stripeAccountId: accountId,
        stripeAccountType: accountType,
        stripeChargesEnabled: chargesEnabled,
        stripeTaxEnabled: chargesEnabled,
        taxRegistrationStatus: chargesEnabled
          ? organization.taxRegistrationStatus === "active"
            ? "active"
            : "pending"
          : "not-configured",
        updatedAt: input.occurredAt,
      })
      .where(eq(organizations.id, organization.id)),
    database.insert(auditLog).values({
      organizationId: organization.id,
      actorType: "system",
      action: "stripe.account_synchronized",
      entityType: "organization",
      entityId: organization.id,
      reason: chargesEnabled
        ? "Stripe confirmed that the connected account can receive Duna payments."
        : "Stripe connected-account requirements remain incomplete or restricted.",
      traceId: input.traceId,
      createdAt: input.occurredAt,
    }),
  ]);
  // Duna Pay: refresh the six-status account view HQ and the publish gate read.
  try {
    await syncPayAccount({
      organizationId: organization.id,
      now: input.occurredAt,
    });
  } catch (error) {
    report(error, {
      event: "pay.account.syncFailed",
      fields: { organizationId: organization.id },
    });
  }
}

function connectAccountTransfersReady(
  object: Readonly<Record<string, unknown>>,
): boolean {
  const capabilities = object.capabilities as
    Readonly<Record<string, unknown>> | undefined;
  return (
    capabilities?.transfers === "active" && object.payouts_enabled === true
  );
}

/**
 * Marks a subscription order paid once its first charge has settled: caps a
 * payment plan at its number of installments, records tax, and fulfils the
 * purchase. Hosted subscription checkout and the native sheet's first invoice
 * both end here. Safe to run more than once.
 */
export async function projectSubscriptionOrderPaid(input: {
  readonly orderId: string;
  readonly subscriptionId?: string;
  /** What the buyer paid now; defaults to the order's own total. */
  readonly amountTotalMinor?: number;
  readonly currency?: string;
  readonly installment?: {
    readonly count: number;
    readonly firstInvoiceMinor: number;
  };
  /** A free trial started: nothing was charged, the order is settled. */
  readonly trialStarted?: boolean;
  readonly occurredAt: Date;
  readonly traceId: string;
}): Promise<void> {
  const database = getDatabase();
  const { orderId, occurredAt } = input;
  const installmentCheckout = Boolean(input.installment);
  const order = await database.query.orders.findFirst({
    where: eq(orders.id, orderId),
  });
  if (!order) throw new Error("Subscription checkout order was not found");
  const alreadyPaid =
    order.status === "paid" ||
    order.status === "partially-refunded" ||
    order.status === "refunded" ||
    order.status === "disputed";
  if (input.installment) {
    if (!input.subscriptionId) {
      throw new Error("Installment checkout is missing its subscription");
    }
    const capped = await database.query.paymentSchedules.findFirst({
      where: eq(paymentSchedules.orderId, orderId),
    });
    // Capped once per order, whichever caller gets here first or again.
    if (!capped?.stripeSubscriptionScheduleId) {
      const stripeSubscriptionScheduleId =
        await capCatalogInstallmentSubscription({
          subscriptionId: input.subscriptionId,
          installmentCount: input.installment.count,
          idempotencyKey: `installment-cap:${orderId}`,
        });
      await attachInstallmentSubscription({
        orderId,
        stripeSubscriptionId: input.subscriptionId,
        stripeSubscriptionScheduleId,
        now: occurredAt,
      });
    }
  }
  if (!alreadyPaid && input.trialStarted) {
    await database
      .update(orders)
      .set({ status: "paid", updatedAt: occurredAt })
      .where(eq(orders.id, order.id));
  } else if (!alreadyPaid) {
    const amountTotal = input.amountTotalMinor ?? order.totalMinor;
    const checkoutCurrency = input.currency ?? order.currency;
    const firstInvoiceMinor = input.installment?.firstInvoiceMinor ?? 0;
    if (
      checkoutCurrency !== order.currency ||
      (installmentCheckout
        ? !Number.isSafeInteger(firstInvoiceMinor) ||
          firstInvoiceMinor <= 0 ||
          amountTotal < firstInvoiceMinor
        : amountTotal < order.totalMinor)
    ) {
      throw new Error("Subscription checkout amount does not match its order");
    }
    const taxTotalMinor = installmentCheckout
      ? amountTotal - firstInvoiceMinor
      : amountTotal - order.totalMinor;
    await database.batch([
      database
        .update(orders)
        .set({
          status: "paid",
          taxTotalMinor: order.taxTotalMinor + taxTotalMinor,
          totalMinor: installmentCheckout
            ? order.totalMinor + taxTotalMinor
            : amountTotal,
          updatedAt: occurredAt,
        })
        .where(eq(orders.id, order.id)),
      database
        .update(orderTaxContexts)
        .set({
          taxAmountMinor: taxTotalMinor,
          status: "committed",
          committedAt: occurredAt,
        })
        .where(eq(orderTaxContexts.orderId, order.id)),
    ]);
    if (installmentCheckout && taxTotalMinor > 0) {
      const schedule = await database.query.paymentSchedules.findFirst({
        where: eq(paymentSchedules.orderId, order.id),
      });
      if (schedule) {
        await database.batch([
          database
            .update(paymentSchedules)
            .set({
              totalMinor: order.totalMinor + taxTotalMinor,
              termsSnapshot: {
                ...schedule.termsSnapshot,
                taxTotalMinor,
              },
              updatedAt: occurredAt,
            })
            .where(eq(paymentSchedules.id, schedule.id)),
          database
            .update(paymentScheduleInstallments)
            .set({
              amountMinor: firstInvoiceMinor + taxTotalMinor,
              updatedAt: occurredAt,
            })
            .where(
              and(
                eq(paymentScheduleInstallments.scheduleId, schedule.id),
                eq(paymentScheduleInstallments.sequence, 1),
              ),
            ),
        ]);
      }
    }
    if (!installmentCheckout) {
      const existingPayment = await database.query.payments.findFirst({
        where: and(
          eq(payments.orderId, order.id),
          eq(payments.method, "stripe-subscription-checkout"),
          eq(payments.status, "succeeded"),
        ),
      });
      if (!existingPayment) {
        await database.insert(payments).values({
          orderId: order.id,
          method: "stripe-subscription-checkout",
          amountMinor: amountTotal,
          currency: order.currency,
          status: "succeeded",
          createdAt: occurredAt,
          updatedAt: occurredAt,
        });
      }
    }
  }
  await fulfillPaidCatalogOrder(order.id, occurredAt);
  await redeemPromoCodeForOrder(order.id, occurredAt);
  await reconcileTeamEntryPayment(order.id, occurredAt);
  await reconcilePaidOrderDivisionSelections({
    orderId: order.id,
    now: occurredAt,
    requestId: `payment-selection:${input.traceId}`,
  });
  if (!installmentCheckout && !input.trialStarted) {
    await recordPaymentFundSchedule({ orderId: order.id, now: occurredAt });
  }
  await settleMembershipFollowOnOrders({
    membershipOrderId: order.id,
    requestId: input.traceId,
    now: occurredAt,
  });
}

/**
 * Projects a succeeded PaymentIntent into its Duna order: marks it paid,
 * withholds tax, records lineage and funds, and fulfils what was bought.
 * Safe to run more than once and from more than one caller: the payment
 * webhook and the direct status read both end here.
 */
export async function projectSucceededOrderPayment(input: {
  readonly object: Readonly<Record<string, unknown>>;
  readonly occurredAt: Date;
  readonly traceId: string;
}): Promise<void> {
  const object = input.object;
  const database = getDatabase();
  const metadata = object.metadata as
    Readonly<Record<string, unknown>> | undefined;
  const paymentIntentId = typeof object.id === "string" ? object.id : undefined;
  const intentOrder = paymentIntentId
    ? await database.query.orders.findFirst({
        where: eq(orders.stripePaymentIntentId, paymentIntentId),
      })
    : undefined;
  const orderId =
    typeof metadata?.dunaOrderId === "string"
      ? metadata.dunaOrderId
      : intentOrder?.id;
  if (!orderId) throw new Error("Stripe payment is missing dunaOrderId");
  const order = await database.query.orders.findFirst({
    where: eq(orders.id, orderId),
  });
  if (!order) throw new Error("Stripe payment order was not found");
  const nativeSubscription = await nativeSubscriptionForOrder(order.id);
  if (nativeSubscription) {
    // The first invoice of a subscription the native sheet confirmed. It is
    // projected exactly as a hosted subscription checkout is; the invoice
    // webhook then withholds tax and fees, as it does for hosted ones.
    await projectSubscriptionOrderPaid({
      orderId: order.id,
      subscriptionId: nativeSubscription.subscriptionId,
      amountTotalMinor:
        typeof object.amount_received === "number"
          ? object.amount_received
          : undefined,
      currency:
        typeof object.currency === "string"
          ? object.currency.toUpperCase()
          : undefined,
      installment: nativeSubscription.installment,
      occurredAt: input.occurredAt,
      traceId: input.traceId,
    });
    return;
  }
  const amountReceived =
    typeof object.amount_received === "number"
      ? object.amount_received
      : undefined;
  const paymentCurrency =
    typeof object.currency === "string"
      ? object.currency.toUpperCase()
      : undefined;
  if (
    amountReceived === undefined ||
    amountReceived < order.totalMinor ||
    paymentCurrency !== order.currency
  ) {
    throw new Error("Stripe payment amount does not match the Duna order");
  }
  if (!paymentIntentId) throw new Error("Stripe payment intent id is missing");
  const latestCharge =
    typeof object.latest_charge === "string"
      ? object.latest_charge
      : typeof object.latest_charge === "object" &&
          object.latest_charge !== null &&
          "id" in object.latest_charge &&
          typeof object.latest_charge.id === "string"
        ? object.latest_charge.id
        : null;
  if (amountReceived !== order.totalMinor) {
    const taxTotalMinor = amountReceived - order.totalMinor;
    const taxContext = await database.query.orderTaxContexts.findFirst({
      where: eq(orderTaxContexts.orderId, order.id),
    });
    const stripeTransferReversalId =
      taxContext?.stripeTransferReversalId ??
      (await withholdDestinationChargeTax({
        paymentIntentId,
        latestChargeId: latestCharge ?? undefined,
        taxAmountMinor: taxTotalMinor,
        orderId: order.id,
        idempotencyKey: `marketplace-tax:${order.id}:${paymentIntentId}`,
      }));
    await database.batch([
      database
        .update(orders)
        .set({
          taxTotalMinor: order.taxTotalMinor + taxTotalMinor,
          totalMinor: amountReceived,
          updatedAt: input.occurredAt,
        })
        .where(eq(orders.id, order.id)),
      database
        .update(orderTaxContexts)
        .set({
          taxAmountMinor: taxTotalMinor,
          status: "committed",
          committedAt: input.occurredAt,
          stripeTransferReversalId,
          taxWithheldAt: stripeTransferReversalId
            ? input.occurredAt
            : undefined,
        })
        .where(eq(orderTaxContexts.orderId, order.id)),
    ]);
  }
  const applied = await applyOrderPaymentOrRefund({
    order,
    paymentIntentId,
    latestCharge,
    amountReceived,
    occurredAt: input.occurredAt,
    traceId: input.traceId,
  });
  if (!applied) return;
  await ensureCourtBookingMatchForOrder({
    orderId: order.id,
    requestId: input.traceId,
    now: input.occurredAt,
  });
  // Shared bookings: the owner's share starts the reminders; an invited
  // share or the settlement order brings the settlement up to date.
  await afterSharedBookingPayment({
    orderId: order.id,
    now: input.occurredAt,
  });
  const operatorCollectionId =
    typeof metadata?.dunaCollectionId === "string"
      ? metadata.dunaCollectionId
      : undefined;
  if (operatorCollectionId) {
    await database.batch([
      database
        .update(payments)
        .set({ method: "stripe-terminal", updatedAt: input.occurredAt })
        .where(eq(payments.orderId, order.id)),
      database
        .update(operatorPaymentCollections)
        .set({
          status: "succeeded",
          declineCode: null,
          failureCode: null,
          failureMessage: null,
          completedAt: input.occurredAt,
          updatedAt: input.occurredAt,
        })
        .where(eq(operatorPaymentCollections.id, operatorCollectionId)),
      database
        .insert(operatorPaymentEvents)
        .values({
          collectionId: operatorCollectionId,
          organizationId: order.organizationId!,
          eventType: "terminal.approved",
          status: "succeeded",
          idempotencyKey: `stripe:${input.traceId}:operator-payment`,
          message: "Stripe webhook confirmed the card-present payment.",
          details: { paymentIntentId },
          createdAt: input.occurredAt,
        })
        .onConflictDoNothing(),
    ]);
  }
  const capturedPayment = await database.query.payments.findFirst({
    where: and(
      eq(payments.orderId, order.id),
      latestCharge ? eq(payments.stripeChargeId, latestCharge) : undefined,
      eq(payments.status, "succeeded"),
    ),
    orderBy: [asc(payments.createdAt)],
  });
  const organization = order.organizationId
    ? await database.query.organizations.findFirst({
        where: eq(organizations.id, order.organizationId),
      })
    : undefined;
  const lineage =
    capturedPayment && organization?.stripeAccountId
      ? await retrieveStripePaymentLineage({
          paymentIntentId,
          connectedAccountId: organization.stripeAccountId,
        })
      : undefined;
  if (capturedPayment && lineage && order.organizationId) {
    await recordStripePaymentLineage({
      organizationId: order.organizationId,
      orderId: order.id,
      paymentId: capturedPayment.id,
      lineage,
      now: input.occurredAt,
    });
  }
  await fulfillPaidCatalogOrder(order.id, input.occurredAt);
  await redeemPromoCodeForOrder(order.id, input.occurredAt);
  await reconcileTeamEntryPayment(order.id, input.occurredAt);
  await reconcilePaidOrderDivisionSelections({
    orderId: order.id,
    now: input.occurredAt,
    requestId: `payment-selection:${input.traceId}`,
  });
  await recordPaymentFundSchedule({
    orderId: order.id,
    paymentId: capturedPayment?.id,
    lineage,
    processorAvailableAt: latestCharge
      ? await retrieveChargeSettlementAvailableAt(latestCharge)
      : undefined,
    now: input.occurredAt,
  });
  if (capturedPayment && lineage) {
    await postReconciledPaymentJournal({
      order,
      payment: capturedPayment,
      lineage,
      now: input.occurredAt,
    });
  }
  await commitNativeOrderTax(order.id);
  await settleMembershipFollowOnOrders({
    membershipOrderId: order.id,
    requestId: input.traceId,
    now: input.occurredAt,
  });
}

/** The two refusals of `duna_project_order_payment` that mean "too late". */
function paymentRefusal(
  error: unknown,
): "court_booking_hold_expired" | "order_not_payable" | undefined {
  for (
    let candidate = error as
        { readonly message?: string; readonly cause?: unknown } | undefined,
      depth = 0;
    candidate && depth < 5;
    candidate = candidate.cause as typeof candidate, depth += 1
  ) {
    const message = candidate.message ?? "";
    if (message.includes("court_booking_hold_expired")) {
      return "court_booking_hold_expired";
    }
    if (message.includes("order_not_payable")) return "order_not_payable";
  }
  return undefined;
}

function isCourtOverlap(error: unknown): boolean {
  for (
    let candidate = error as
        | {
            readonly code?: string;
            readonly message?: string;
            readonly cause?: unknown;
          }
        | undefined,
      depth = 0;
    candidate && depth < 5;
    candidate = candidate.cause as typeof candidate, depth += 1
  ) {
    if (
      candidate.code === "23P01" ||
      candidate.message?.includes("court_bookings_no_overlap")
    ) {
      return true;
    }
  }
  return false;
}

/** How long a re-taken court hold lasts while the payment is applied. */
const RETAKEN_HOLD_MINUTES = 10;

/**
 * A court payment landed after its hold lapsed (FINDINGS F3). If the court
 * is still free for that time, the hold is taken again in one statement
 * (the no-overlap constraint refuses it if anyone else holds or booked the
 * court), so the payment can be applied. Only a booking the order itself
 * made, still pending and not yet started, is re-taken; a share of a split
 * booking follows the booking. Returns whether the hold is live again.
 */
async function retakeLapsedCourtHold(input: {
  readonly orderId: string;
  readonly at: Date;
  readonly traceId: string;
}): Promise<boolean> {
  const database = getDatabase();
  const order = await database.query.orders.findFirst({
    where: eq(orders.id, input.orderId),
  });
  const booking = await database.query.courtBookings.findFirst({
    where: eq(courtBookings.orderId, input.orderId),
  });
  if (
    order?.status !== "pending" ||
    !booking ||
    !["held", "expired"].includes(booking.status) ||
    booking.startsAt <= input.at
  ) {
    return false;
  }
  const holdExpiresAt = new Date(
    Math.min(
      input.at.getTime() + RETAKEN_HOLD_MINUTES * 60_000,
      booking.startsAt.getTime(),
    ),
  );
  try {
    await database.batch([
      // Lapsed holds of other attempts no longer block the court, exactly
      // as a new hold treats them.
      database
        .update(courtBookings)
        .set({ status: "expired", updatedAt: input.at })
        .where(
          and(
            eq(courtBookings.courtId, booking.courtId),
            eq(courtBookings.status, "held"),
            lt(courtBookings.holdExpiresAt, input.at),
            ne(courtBookings.id, booking.id),
          ),
        ),
      database
        .update(courtBookings)
        .set({ status: "held", holdExpiresAt, updatedAt: input.at })
        .where(
          and(
            eq(courtBookings.id, booking.id),
            inArray(courtBookings.status, ["held", "expired"]),
          ),
        ),
      database.insert(auditLog).values({
        organizationId: booking.organizationId,
        actorType: "system",
        action: "court-booking.hold_retaken",
        entityType: "court-booking",
        entityId: booking.id,
        reason:
          "The payment landed after the hold lapsed and the court was still free, so the hold was taken again to apply it.",
        traceId: input.traceId,
        createdAt: input.at,
      }),
    ]);
    return true;
  } catch (error) {
    if (isCourtOverlap(error)) return false;
    throw error;
  }
}

/**
 * Applies a succeeded payment to its order. A payment that can no longer be
 * applied (the order ended, or the court hold lapsed and the court is gone)
 * is never left taken and unapplied: it is refunded in full through the
 * automatic refund path, the order is ended with that reason, and the payer
 * is told (FINDINGS F2, F3). Returns whether the payment was applied.
 *
 * Crash safety: every step is idempotent and keyed by the payment, so the
 * retried webhook job either applies the payment (the order reads `paid`) or
 * resumes the same refund.
 */
async function applyOrderPaymentOrRefund(input: {
  readonly order: typeof orders.$inferSelect;
  readonly paymentIntentId: string;
  readonly latestCharge: string | null;
  readonly amountReceived: number;
  readonly occurredAt: Date;
  readonly traceId: string;
}): Promise<boolean> {
  const database = getDatabase();
  const project = () =>
    database.execute(sql`
      SELECT duna_project_order_payment(
        ${input.order.id}::uuid,
        ${input.paymentIntentId}::text,
        ${input.latestCharge}::text,
        ${input.occurredAt}::timestamptz,
        ${input.traceId}::text
      )
    `);
  let refusal: ReturnType<typeof paymentRefusal>;
  try {
    await project();
    return true;
  } catch (error) {
    refusal = paymentRefusal(error);
    if (!refusal) throw error;
  }
  if (
    refusal === "court_booking_hold_expired" &&
    (await retakeLapsedCourtHold({
      orderId: input.order.id,
      at: input.occurredAt,
      traceId: input.traceId,
    }))
  ) {
    try {
      await project();
      return true;
    } catch (error) {
      refusal = paymentRefusal(error);
      if (!refusal) throw error;
    }
  }
  await refundUnappliedPayment({
    orderId: input.order.id,
    paymentIntentId: input.paymentIntentId,
    amountMinor: input.amountReceived,
    currency: input.order.currency,
    why:
      refusal === "court_booking_hold_expired" ? "court-taken" : "order-ended",
    traceId: input.traceId,
    now: input.occurredAt,
  });
  await releaseUnpaidOrder({
    orderId: input.order.id,
    action: "order.checkout_expired",
    traceId: input.traceId,
    now: input.occurredAt,
    onlyIfPending: true,
  });
  return false;
}

/**
 * The subscription the native sheet created for an order, read from the
 * order's fulfilment. Hosted orders have none.
 */
async function nativeSubscriptionForOrder(orderId: string): Promise<
  | {
      readonly subscriptionId: string;
      readonly installment?: {
        readonly count: number;
        readonly firstInvoiceMinor: number;
      };
    }
  | undefined
> {
  const fulfillment = await getDatabase().query.catalogFulfillments.findFirst({
    where: eq(catalogFulfillments.orderId, orderId),
  });
  const details = fulfillment?.details;
  const subscriptionId =
    typeof details?.nativeSubscriptionId === "string"
      ? details.nativeSubscriptionId
      : undefined;
  if (!subscriptionId) return undefined;
  const count = Number(details?.installmentCount ?? 0);
  const installmentAmountMinor = Number(details?.installmentAmountMinor ?? 0);
  const serviceFeeMinor = Number(details?.consumerServiceFeeMinor ?? 0);
  return {
    subscriptionId,
    installment:
      details?.paymentOption === "installments" &&
      Number.isSafeInteger(count) &&
      count >= 2
        ? {
            count,
            firstInvoiceMinor: installmentAmountMinor + serviceFeeMinor,
          }
        : undefined,
  };
}

/**
 * Records the tax of a paid one-off native order with the tax engine, once.
 * Hosted checkout records its own.
 */
async function commitNativeOrderTax(orderId: string): Promise<void> {
  const database = getDatabase();
  const taxContext = await database.query.orderTaxContexts.findFirst({
    where: eq(orderTaxContexts.orderId, orderId),
  });
  if (
    !taxContext?.stripeTaxCalculationId ||
    taxContext.stripeTaxTransactionId
  ) {
    return;
  }
  const stripeTaxTransactionId = await recordNativeTaxTransaction({
    calculationId: taxContext.stripeTaxCalculationId,
    orderId,
  });
  await database
    .update(orderTaxContexts)
    .set({ stripeTaxTransactionId })
    .where(eq(orderTaxContexts.orderId, orderId));
}

/**
 * Reverses recorded native-order tax when its payment is refunded. Hosted
 * checkout's tax follows its refund by itself.
 */
export async function reverseNativeOrderTaxForRefund(
  object: Readonly<Record<string, unknown>>,
): Promise<void> {
  const refundId = optionalString(object, "id");
  const paymentIntentId = optionalString(object, "payment_intent");
  const amount = typeof object.amount === "number" ? object.amount : 0;
  if (!refundId || !paymentIntentId || amount <= 0) return;
  if (object.status !== "succeeded") return;
  const database = getDatabase();
  const order = await database.query.orders.findFirst({
    where: eq(orders.stripePaymentIntentId, paymentIntentId),
  });
  if (!order) return;
  const taxContext = await database.query.orderTaxContexts.findFirst({
    where: eq(orderTaxContexts.orderId, order.id),
  });
  if (!taxContext?.stripeTaxTransactionId) return;
  await reverseNativeTaxTransaction({
    transactionId: taxContext.stripeTaxTransactionId,
    refundId,
    mode: amount >= order.totalMinor ? "full" : "partial",
    flatAmountMinor: amount >= order.totalMinor ? undefined : -amount,
  });
}

export type UnpaidOrderEnding =
  "order.checkout_expired" | "order.payment_failed";

/**
 * Ends an order that was never paid and releases everything it held: stock,
 * promo code, registration, pickup place, tickets, court and session place.
 * The payment-failed and checkout-expired webhooks and the abandoned-checkout
 * sweep all end here. Does nothing to an order that is not pending.
 */
export async function releaseUnpaidOrder(input: {
  readonly orderId: string;
  readonly action: UnpaidOrderEnding;
  readonly traceId: string;
  readonly now: Date;
  /** Act only on a pending order (the webhooks and the sweep both do). */
  readonly onlyIfPending?: boolean;
}): Promise<boolean> {
  const database = getDatabase();
  const { orderId, action } = input;
  const failedAt = input.now;
  const failedOrder = await database.query.orders.findFirst({
    where: eq(orders.id, orderId),
  });
  if (input.onlyIfPending && failedOrder?.status !== "pending") return false;
  if (failedOrder?.organizationId) {
    await releaseCatalogOrderInventory(
      failedOrder.organizationId,
      orderId,
      failedAt,
    );
  }
  await releasePromoCodeForOrder(orderId, failedAt);
  await database.batch([
    database
      .update(orders)
      .set({
        status: action === "order.checkout_expired" ? "cancelled" : "failed",
        updatedAt: failedAt,
      })
      .where(
        input.onlyIfPending
          ? and(eq(orders.id, orderId), eq(orders.status, "pending"))
          : eq(orders.id, orderId),
      ),
    database
      .update(registrations)
      .set({
        status: "cancelled",
        updatedAt: failedAt,
      })
      .where(eq(registrations.orderId, orderId)),
    database
      .update(pickupParticipants)
      .set({
        status: "cancelled",
        updatedAt: failedAt,
      })
      .where(eq(pickupParticipants.orderId, orderId)),
    database
      .update(tickets)
      .set({
        status: "void",
        updatedAt: failedAt,
      })
      .where(eq(tickets.orderId, orderId)),
    database
      .update(courtBookings)
      .set({
        status: action === "order.checkout_expired" ? "expired" : "cancelled",
        holdExpiresAt: null,
        updatedAt: failedAt,
      })
      .where(eq(courtBookings.orderId, orderId)),
    database
      .update(courtBookingParticipants)
      .set({
        status: "cancelled",
        updatedAt: failedAt,
      })
      .where(eq(courtBookingParticipants.orderId, orderId)),
    database
      .update(catalogFulfillments)
      .set({ status: "cancelled", updatedAt: failedAt })
      .where(eq(catalogFulfillments.orderId, orderId)),
    // A tryout place held for this payment is free again.
    database
      .update(trainingTryoutRegistrations)
      .set({
        status: "cancelled",
        cancelledAt: failedAt,
        updatedAt: failedAt,
      })
      .where(
        and(
          eq(trainingTryoutRegistrations.orderId, orderId),
          eq(trainingTryoutRegistrations.status, "pending-payment"),
        ),
      ),
    database.insert(auditLog).values({
      actorType: "system",
      action,
      entityType: "order",
      entityId: orderId,
      reason:
        action === "order.checkout_expired"
          ? "Stripe checkout expired and its capacity hold was released."
          : "Stripe payment failed and its capacity hold was released.",
      traceId: input.traceId,
      createdAt: failedAt,
    }),
  ]);
  await releaseMembershipFollowOnOrders({
    membershipOrderId: orderId,
    now: failedAt,
  });
  return true;
}

async function processStripeWorkflow(
  payload: Readonly<Record<string, unknown>>,
): Promise<void> {
  const webhookEventId = stringField(payload, "webhookEventId");
  const database = getDatabase();
  const webhook = await database.query.webhookEvents.findFirst({
    where: eq(webhookEvents.id, webhookEventId),
  });
  if (!webhook) throw new Error("Persisted Stripe webhook was not found");
  if (!webhook.signatureVerified)
    throw new Error("Stripe webhook signature was not verified");

  const action = stringField(payload, "action");
  const eventPayload = webhook.payload as {
    readonly id?: string;
    readonly created?: number;
    readonly data?: { readonly object?: Readonly<Record<string, unknown>> };
  };
  const object = eventPayload.data?.object;
  if (!object) throw new Error("Stripe event object is missing");
  const occurredAt =
    typeof eventPayload.created === "number"
      ? new Date(eventPayload.created * 1_000)
      : new Date();

  if (
    await processWebsiteStripeEvent(webhook.payload as unknown as Stripe.Event)
  ) {
    // Website add-ons never flow into organization plans or player membership benefits.
  } else if (action === "membership.synchronized") {
    await synchronizeSubscription({
      object,
      occurredAt,
      traceId: eventPayload.id ?? webhook.providerEventId,
    });
  } else if (action === "membership.payment_succeeded") {
    await applyMembershipCycleBenefits({
      object,
      occurredAt,
      traceId: eventPayload.id ?? webhook.providerEventId,
    });
  } else if (action === "membership.payment_failed") {
    await markMembershipPaymentFailed({
      object,
      occurredAt,
      traceId: eventPayload.id ?? webhook.providerEventId,
    });
  } else if (action === "connect.synchronized") {
    await synchronizeConnectAccount({
      object,
      occurredAt,
      traceId: eventPayload.id ?? webhook.providerEventId,
    });
  } else if (action === "payout.synchronized") {
    await synchronizeMoneyPayout({ object, now: occurredAt });
  } else if (action === "dispute.synchronized") {
    await synchronizeMoneyDispute({ object, now: occurredAt });
  } else if (action === "refund.synchronized") {
    await synchronizeMoneyRefund({ object, now: occurredAt });
    await reverseNativeOrderTaxForRefund(object);
  } else if (action === "identity.synchronized") {
    await synchronizeIdentityVerification({
      object,
      eventType: webhook.eventType,
      occurredAt,
      traceId: eventPayload.id ?? webhook.providerEventId,
    });
  } else if (action === "order.payment_succeeded") {
    await projectSucceededOrderPayment({
      object,
      occurredAt,
      traceId: eventPayload.id ?? webhook.providerEventId,
    });
  } else if (action === "checkout.completed") {
    const mode = optionalString(object, "mode");
    if (mode === "subscription") {
      const paymentStatus = optionalString(object, "payment_status");
      if (paymentStatus !== "paid" && paymentStatus !== "no_payment_required") {
        throw new Error(
          "Subscription checkout completed without a settled payment status",
        );
      }
      const metadata = object.metadata as
        Readonly<Record<string, unknown>> | undefined;
      const installmentCount = Number(metadata?.dunaInstallmentCount ?? 0);
      const installmentCheckout =
        metadata?.dunaPaymentOption === "installments" &&
        Number.isSafeInteger(installmentCount) &&
        installmentCount >= 2;
      const orderId =
        typeof metadata?.dunaOrderId === "string"
          ? metadata.dunaOrderId
          : undefined;
      if (
        !orderId &&
        (metadata?.product === "duna-membership" ||
          metadata?.product === "duna-hq")
      ) {
        return;
      }
      if (!orderId) {
        throw new Error("Subscription checkout is missing dunaOrderId");
      }
      await projectSubscriptionOrderPaid({
        orderId,
        subscriptionId: optionalString(object, "subscription"),
        amountTotalMinor:
          typeof object.amount_total === "number"
            ? object.amount_total
            : undefined,
        currency:
          typeof object.currency === "string"
            ? object.currency.toUpperCase()
            : undefined,
        installment: installmentCheckout
          ? {
              count: installmentCount,
              firstInvoiceMinor: Number(
                metadata?.dunaInstallmentFirstInvoiceMinor ?? 0,
              ),
            }
          : undefined,
        occurredAt,
        traceId: webhook.providerEventId,
      });
    }
  } else if (
    action === "order.payment_failed" ||
    action === "order.checkout_expired"
  ) {
    const metadata = object.metadata as
      Readonly<Record<string, unknown>> | undefined;
    const failedPaymentIntentId =
      typeof object.id === "string" ? object.id : undefined;
    const intentOrder = failedPaymentIntentId
      ? await database.query.orders.findFirst({
          where: eq(orders.stripePaymentIntentId, failedPaymentIntentId),
        })
      : undefined;
    const orderId =
      typeof metadata?.dunaOrderId === "string"
        ? metadata.dunaOrderId
        : intentOrder?.id;
    const operatorCollectionId =
      typeof metadata?.dunaCollectionId === "string"
        ? metadata.dunaCollectionId
        : undefined;
    if (operatorCollectionId && action === "order.payment_failed") {
      const lastPaymentError = object.last_payment_error as
        Readonly<Record<string, unknown>> | undefined;
      const declineCode = optionalString(
        lastPaymentError ?? {},
        "decline_code",
      );
      const failureCode = optionalString(lastPaymentError ?? {}, "code");
      const failureMessage = optionalString(lastPaymentError ?? {}, "message");
      const collection =
        await database.query.operatorPaymentCollections.findFirst({
          where: eq(operatorPaymentCollections.id, operatorCollectionId),
        });
      if (collection && collection.status !== "succeeded") {
        const nextStatus = declineCode ? "declined" : "failed";
        await database.batch([
          database
            .update(operatorPaymentCollections)
            .set({
              status: nextStatus,
              declineCode: declineCode ?? null,
              failureCode: failureCode ?? null,
              failureMessage: failureMessage ?? null,
              updatedAt: occurredAt,
            })
            .where(eq(operatorPaymentCollections.id, operatorCollectionId)),
          database
            .insert(operatorPaymentEvents)
            .values({
              collectionId: operatorCollectionId,
              organizationId: collection.organizationId,
              eventType: declineCode ? "terminal.declined" : "terminal.error",
              status: nextStatus,
              processorCode: declineCode ?? failureCode,
              message:
                failureMessage ?? "Stripe reported a card-present failure.",
              idempotencyKey: `stripe:${eventPayload.id ?? webhook.providerEventId}:operator-payment`,
              details: {},
              createdAt: occurredAt,
            })
            .onConflictDoNothing(),
        ]);
      }
      return;
    }
    const endedOrder = orderId
      ? await database.query.orders.findFirst({
          where: eq(orders.id, orderId),
        })
      : undefined;
    // A decline is not the end of an order whose payment can still be made:
    // the buyer can try another card on the same hosted page or in the same
    // native sheet, on the same payment. Ending the order here made a later
    // success unpayable (FINDINGS F2). Such an order ends only when its page
    // expires (checkout.session.expired), when the buyer cancels, or when
    // the abandoned-checkout sweep ends it after making the payment
    // unpayable (native-checkout.ts). An order the sweep would never see (no
    // hosted page and no expiry) still ends on the decline, as before.
    const stillPayable =
      action === "order.payment_failed" &&
      endedOrder?.status === "pending" &&
      (endedOrder.checkoutSurface === "native" ||
        endedOrder.stripeCheckoutSessionId !== null ||
        endedOrder.expiresAt !== null);
    if (orderId && !stillPayable) {
      // Only a pending order is ended: a late decline or page expiry never
      // undoes a payment that was already applied (FINDINGS F12).
      await releaseUnpaidOrder({
        orderId,
        action,
        traceId: eventPayload.id ?? webhook.providerEventId,
        now: occurredAt,
        onlyIfPending: true,
      });
    }
  }

  // Each raw event remains replayable after projection so corrected handlers
  // can be rerun without asking Stripe to resend it.
  await database
    .update(webhookEvents)
    .set({
      status: "processed",
      attempts: sql`${webhookEvents.attempts} + 1`,
      processedAt: new Date(),
      error: null,
    })
    .where(eq(webhookEvents.id, webhook.id));
}

async function claimWorkflowJob(
  id: string,
  now: Date,
): Promise<
  | {
      readonly id: string;
      readonly kind: string;
      readonly payload: Readonly<Record<string, unknown>>;
      readonly attempts: number;
      readonly maximumAttempts: number;
      readonly lockToken: string;
    }
  | undefined
> {
  const database = getDatabase();
  const lockToken = crypto.randomUUID();
  await failExhaustedLeases({ id, now });
  const [stale] = await database
    .select({ kind: workflowJobs.kind, attempts: workflowJobs.attempts })
    .from(workflowJobs)
    .where(and(eq(workflowJobs.id, id), leaseExpired(now)));
  const [claimed] = await database
    .update(workflowJobs)
    .set({
      status: "running",
      attempts: sql`${workflowJobs.attempts} + 1`,
      lockedAt: now,
      lockToken,
      updatedAt: now,
    })
    .where(
      and(
        eq(workflowJobs.id, id),
        or(
          and(
            eq(workflowJobs.status, "queued"),
            lte(workflowJobs.availableAt, now),
          ),
          and(
            eq(workflowJobs.status, "retry"),
            lte(workflowJobs.availableAt, now),
          ),
          leaseExpired(now),
        ),
      ),
    )
    .returning({
      id: workflowJobs.id,
      kind: workflowJobs.kind,
      payload: workflowJobs.payload,
      attempts: workflowJobs.attempts,
      maximumAttempts: workflowJobs.maximumAttempts,
      lockToken: workflowJobs.lockToken,
    });
  if (!claimed?.lockToken) return undefined;
  if (stale) {
    // Alert-worthy: a run was cut off (timeout or deploy) part-way. The job
    // is retried from the start; every handler is idempotent.
    log.warn("workflow.job_lease_reclaimed", {
      kind: stale.kind,
      attempts: stale.attempts,
    });
  }
  return { ...claimed, lockToken: claimed.lockToken };
}

/**
 * How long a claimed job may run before it is presumed dead (FINDINGS G4).
 * Longer than any function that runs jobs (300 seconds), so a live run is
 * never taken from under itself.
 */
export const WORKFLOW_JOB_LEASE_MINUTES = 15;

/**
 * Only runs cut off within this window are reclaimed. An older stuck job
 * (from before leases existed) is not replayed out of order by itself; it is
 * listed, read only, by `scripts/money-findings-diagnostic.ts`.
 */
const WORKFLOW_JOB_RECLAIM_WINDOW_HOURS = 48;

/** A job claimed longer ago than its lease, with attempts left. */
function leaseExpired(now: Date) {
  return and(
    eq(workflowJobs.status, "running"),
    lt(
      workflowJobs.lockedAt,
      new Date(now.getTime() - WORKFLOW_JOB_LEASE_MINUTES * 60_000),
    ),
    gt(
      workflowJobs.lockedAt,
      new Date(now.getTime() - WORKFLOW_JOB_RECLAIM_WINDOW_HOURS * 3_600_000),
    ),
    sql`${workflowJobs.attempts} < ${workflowJobs.maximumAttempts}`,
  );
}

/**
 * A job that died running on its last attempt is marked failed, with a log
 * line worth an alert, instead of being run again past its cap.
 */
async function failExhaustedLeases(input: {
  readonly id?: string;
  readonly now: Date;
}): Promise<void> {
  const failed = await getDatabase()
    .update(workflowJobs)
    .set({
      status: "failed",
      lockedAt: null,
      lockToken: null,
      lastError: "The job's run ended without finishing, on its last attempt.",
      updatedAt: input.now,
    })
    .where(
      and(
        input.id ? eq(workflowJobs.id, input.id) : undefined,
        eq(workflowJobs.status, "running"),
        lt(
          workflowJobs.lockedAt,
          new Date(input.now.getTime() - WORKFLOW_JOB_LEASE_MINUTES * 60_000),
        ),
        gt(
          workflowJobs.lockedAt,
          new Date(
            input.now.getTime() - WORKFLOW_JOB_RECLAIM_WINDOW_HOURS * 3_600_000,
          ),
        ),
        sql`${workflowJobs.attempts} >= ${workflowJobs.maximumAttempts}`,
      ),
    )
    .returning({ kind: workflowJobs.kind });
  for (const job of failed) {
    log.error("workflow.job_lease_exhausted", { kind: job.kind });
  }
}

export async function processWorkflowJobById(
  id: string,
  now = new Date(),
): Promise<WorkflowJobResult | undefined> {
  if (!isDatabaseConfigured()) return undefined;
  const database = getDatabase();
  const claimed = await claimWorkflowJob(id, now);
  if (!claimed) {
    const existing = await database.query.workflowJobs.findFirst({
      where: eq(workflowJobs.id, id),
    });
    if (!existing) return undefined;
    return {
      id: existing.id,
      kind: existing.kind,
      status: workflowStatus(existing.status),
      attempts: existing.attempts,
      completedAt: existing.completedAt?.toISOString(),
    };
  }

  try {
    if (claimed.kind.startsWith("stripe.")) {
      await processStripeWorkflow(claimed.payload);
    } else if (claimed.kind === "sand.profile-import") {
      await processPlayerSourceConnection(claimed.payload);
    } else if (claimed.kind === "sand.auto-approve-match") {
      await processSandAutoApproveMatch(claimed.payload);
    } else if (claimed.kind === "privacy.account-containment") {
      await containAccountMedia({
        requestId: stringField(claimed.payload, "requestId"),
        personId: stringField(claimed.payload, "personId"),
        now,
      });
    } else if (claimed.kind === "privacy.account-deletion") {
      await permanentlyDeleteAccount({
        requestId: stringField(claimed.payload, "requestId"),
        personId: stringField(claimed.payload, "personId"),
        workflowJobId: claimed.id,
        now,
      });
    } else if (claimed.kind === "messaging.safesport-screen") {
      await processMessageSafetyWorkflow(
        { ...claimed.payload, traceId: claimed.id },
        now,
      );
    } else if (claimed.kind === "messaging.push-message") {
      await dispatchMessagingPushNotifications(claimed.payload, now);
    } else if (claimed.kind === "concierge.deliver") {
      // Concierge (B7): one outside-channel delivery; throws only to retry
      // the same channel.
      await processConciergeDelivery(
        {
          ...claimed.payload,
          jobAttempts: claimed.attempts,
          maximumAttempts: claimed.maximumAttempts,
        },
        now,
      );
    } else if (claimed.kind === "live.deliver-notices") {
      // Duna Live: a delivery pass that failed is tried again; a notice
      // that has waited too long is recorded as expired, never sent late.
      await deliverLiveNotices({
        sessionId: stringField(claimed.payload, "sessionId"),
        now,
      });
    } else if (claimed.kind === "messaging.push-receipts") {
      await processMessagingPushReceipts(claimed.payload, now);
    } else if (claimed.kind === "membership.renewal-reminder") {
      await sendMembershipRenewalReminder(claimed.payload, now);
    } else if (claimed.kind === "membership.policy-acknowledgment") {
      await sendMembershipPolicyAcknowledgment(claimed.payload, now);
    } else if (claimed.kind === "demo.seed") {
      // Demo clubs (../demo): build a club from empty. Loaded on demand: the
      // seeder drives the whole router.
      const { runDemoSeedJob } = await import("./demo/jobs");
      await runDemoSeedJob(claimed.payload, now);
    } else if (claimed.kind === "demo.showcase.seed") {
      // Showcase demos (../demo/showcase.ts): a real club's demo copy.
      const { runShowcaseSeedJob } = await import("./demo/showcase");
      await runShowcaseSeedJob(claimed.payload, now);
    } else if (claimed.kind === PREMIUM_DOUBLE_BILLING_JOB) {
      await resolvePremiumDoubleBilling(claimed.payload, now);
    } else if (claimed.kind === "rating.rebuild") {
      // Duna Rating: replay every rated match (the one-off recalibration
      // after a model change is queued by its migration).
      const { rebuildDunaRatingProjection } =
        await import("./services/duna-rating/projection");
      // Each match counts once: results imported more than once are set
      // aside (and their import records marked duplicate) before the replay.
      const { setAsideDuplicateResults } =
        await import("./services/duna-rating/duplicates");
      await setAsideDuplicateResults({ requestId: claimed.id, now });
      const reason = claimed.payload.reason;
      await rebuildDunaRatingProjection({
        reason:
          typeof reason === "string" && reason.trim()
            ? reason.slice(0, 500)
            : "Duna Rating projection replayed by a workflow job.",
        requestId: claimed.id,
        now,
      });
    } else if (claimed.kind === "rating.profile-prior") {
      // Onboarding saved a competition level: start the rating from it.
      const { applyDunaRatingProfilePrior } =
        await import("./services/duna-rating/profile-prior");
      await applyDunaRatingProfilePrior({
        personId: stringField(claimed.payload, "personId"),
        requestId: claimed.id,
        now,
      });
    } else {
      throw new Error(`No workflow handler is registered for ${claimed.kind}`);
    }
    const completedAt = new Date();
    await database
      .update(workflowJobs)
      .set({
        status: "succeeded",
        completedAt,
        lockedAt: null,
        lockToken: null,
        lastError: null,
        updatedAt: completedAt,
      })
      .where(
        and(
          eq(workflowJobs.id, claimed.id),
          eq(workflowJobs.lockToken, claimed.lockToken),
          eq(workflowJobs.status, "running"),
        ),
      );
    return {
      id: claimed.id,
      kind: claimed.kind,
      status: "succeeded",
      attempts: claimed.attempts,
      completedAt: completedAt.toISOString(),
    };
  } catch (error) {
    const terminal = claimed.attempts >= claimed.maximumAttempts;
    const message =
      error instanceof Error ? error.message : "Unknown workflow failure";
    await database
      .update(workflowJobs)
      .set({
        status: terminal ? "failed" : "retry",
        availableAt: terminal
          ? now
          : new Date(now.getTime() + retryDelayMilliseconds(claimed.attempts)),
        lockedAt: null,
        lockToken: null,
        lastError: message,
        updatedAt: now,
      })
      .where(
        and(
          eq(workflowJobs.id, claimed.id),
          eq(workflowJobs.lockToken, claimed.lockToken),
          eq(workflowJobs.status, "running"),
        ),
      );
    throw error;
  }
}

export async function recoverReadyWorkflowJobs(input?: {
  readonly limit?: number;
  readonly now?: Date;
}): Promise<readonly WorkflowJobResult[]> {
  if (!isDatabaseConfigured()) return [];
  const database = getDatabase();
  const now = input?.now ?? new Date();
  await failExhaustedLeases({ now });
  const candidates = await database
    .select({ id: workflowJobs.id })
    .from(workflowJobs)
    .where(
      and(
        or(
          and(
            eq(workflowJobs.status, "queued"),
            lte(workflowJobs.availableAt, now),
          ),
          and(
            eq(workflowJobs.status, "retry"),
            lte(workflowJobs.availableAt, now),
          ),
          leaseExpired(now),
        ),
      ),
    )
    .orderBy(asc(workflowJobs.availableAt), asc(workflowJobs.createdAt))
    .limit(Math.min(100, Math.max(1, input?.limit ?? 25)));
  const settled = await Promise.allSettled(
    candidates.map(({ id }) => processWorkflowJobById(id, now)),
  );
  return settled.flatMap((result) =>
    result.status === "fulfilled" && result.value ? [result.value] : [],
  );
}
