/**
 * Premium is never billed twice: once through the App Store and once on the
 * web (docs/state-machines/money/duna-premium-entitlement.md, finding F9).
 *
 * - Each side refuses to start while the other side can still bill: the app
 *   is told a purchase is not available while a web subscription is active,
 *   trialing, paused or retrying a payment (`webPremiumThatCanBill`), and web
 *   checkout refuses while an App Store subscription is active, in its grace
 *   period or in billing retry (`appleSubscriptionCanStillBill`).
 * - If both still end up set to bill (a purchase in the seconds before the
 *   other was stored, a web retry that succeeds after the app purchase), the
 *   web subscription is cancelled at once and the unused part of its last
 *   paid period is refunded, as the processor quotes it
 *   (`resolvePremiumDoubleBilling`, a workflow job), and the person is told
 *   by e-mail. Apple cannot be cancelled by Duna, so the web side always
 *   gives way while the App Store is paid.
 *
 * Only the App Store environment that is real money on this deployment
 * counts (production on the production deployment, the sandbox on a test
 * deployment): a TestFlight test purchase never cancels a real web
 * subscription.
 *
 * Logs carry an event name and counts only: no person, no amount.
 */
import {
  DEFAULT_MEMBERSHIP_SUBSCRIPTION_POLICY,
  PLATFORM_MEMBERSHIP_TIER_CODES,
  type MembershipSubscriptionPolicy,
} from "@duna/core";
import {
  appleSubscriptions,
  auditLog,
  getDatabase,
  getTransactionalDatabase,
  memberships,
  membershipTiers,
  people,
  workflowJobs,
} from "@duna/db";
import { log } from "@duna/observability";
import { and, asc, eq, gt, inArray, isNull } from "drizzle-orm";
import {
  cancelMembershipSubscription,
  getStripeClient,
  refundPayment,
} from "../../payments";
import { sendTransactionalEmail } from "../../resend";
import { appleGrantingEnvironments } from "./config";
import type { AppleEnvironment } from "./state";

/** Stripe subscription statuses that can still take a payment. */
export const WEB_PREMIUM_BILLING_STATUSES = [
  "active",
  "trialing",
  "past_due",
  "unpaid",
  "incomplete",
  "paused",
] as const;

/** App Store states in which Apple can still charge the person. */
export const APPLE_BILLING_STATUSES = [
  "active",
  "grace_period",
  "billing_retry",
] as const;

export const PREMIUM_DOUBLE_BILLING_JOB = "premium.web-cancel-for-app-store";

const STARTED = "premium.web_cancel_for_app_store.started";
const DONE = "premium.web_cancel_for_app_store.done";

type Transaction = Parameters<
  Parameters<ReturnType<typeof getTransactionalDatabase>["transaction"]>[0]
>[0];
type Writer = ReturnType<typeof getDatabase> | Transaction;

/** The App Store environment whose purchases are real money here. */
export function realAppleEnvironment(
  environment: NodeJS.ProcessEnv = process.env,
): AppleEnvironment {
  return appleGrantingEnvironments(environment).includes("production")
    ? "production"
    : "sandbox";
}

/** The person's web Premium subscriptions that can still take a payment. */
export async function webPremiumThatCanBill(
  personId: string,
  database: Writer = getDatabase(),
) {
  return database
    .select({
      id: memberships.id,
      status: memberships.status,
      stripeSubscriptionId: memberships.stripeSubscriptionId,
    })
    .from(memberships)
    .innerJoin(membershipTiers, eq(memberships.tierId, membershipTiers.id))
    .where(
      and(
        eq(memberships.personId, personId),
        inArray(memberships.status, [...WEB_PREMIUM_BILLING_STATUSES]),
        isNull(membershipTiers.organizationId),
        inArray(membershipTiers.code, [...PLATFORM_MEMBERSHIP_TIER_CODES]),
      ),
    );
}

/** Whether an App Store subscription of the person's can still charge them. */
export async function appleSubscriptionCanStillBill(
  personId: string,
  environment: NodeJS.ProcessEnv = process.env,
): Promise<boolean> {
  const row = (
    await getDatabase()
      .select({ id: appleSubscriptions.id })
      .from(appleSubscriptions)
      .where(
        and(
          eq(appleSubscriptions.personId, personId),
          eq(appleSubscriptions.environment, realAppleEnvironment(environment)),
          inArray(appleSubscriptions.status, [...APPLE_BILLING_STATUSES]),
          isNull(appleSubscriptions.revokedAt),
        ),
      )
      .limit(1)
  )[0];
  return Boolean(row);
}

/** An App Store subscription Apple has been paid for, for the current period. */
async function paidAppleSubscription(
  personId: string,
  now: Date,
  environment: NodeJS.ProcessEnv,
  database: Writer,
) {
  return (
    await database
      .select({ id: appleSubscriptions.id })
      .from(appleSubscriptions)
      .where(
        and(
          eq(appleSubscriptions.personId, personId),
          eq(appleSubscriptions.environment, realAppleEnvironment(environment)),
          eq(appleSubscriptions.status, "active"),
          isNull(appleSubscriptions.revokedAt),
          gt(appleSubscriptions.expiresAt, now),
        ),
      )
      .limit(1)
  )[0];
}

/**
 * When the App Store is paid and a web subscription can still bill, queue
 * the job that cancels the web one. Safe to call any number of times: one
 * job per web subscription; a finished or failed job is queued again (it
 * does nothing once the web subscription has been dealt with). Pass the
 * transaction that changed either side so the job is written with it.
 */
export async function queuePremiumDoubleBillingCheck(input: {
  readonly personId: string;
  readonly now: Date;
  readonly traceId?: string;
  readonly environment?: NodeJS.ProcessEnv;
  readonly database?: Writer;
}): Promise<number> {
  const database = input.database ?? getDatabase();
  const environment = input.environment ?? process.env;
  const apple = await paidAppleSubscription(
    input.personId,
    input.now,
    environment,
    database,
  );
  if (!apple) return 0;
  const web = await webPremiumThatCanBill(input.personId, database);
  for (const membership of web) {
    if (!membership.stripeSubscriptionId) continue;
    await database
      .insert(workflowJobs)
      .values({
        kind: PREMIUM_DOUBLE_BILLING_JOB,
        idempotencyKey: `premium-web-cancel:${membership.id}`,
        personId: input.personId,
        payload: { membershipId: membership.id, personId: input.personId },
        availableAt: input.now,
        traceId: input.traceId ?? null,
        createdAt: input.now,
        updatedAt: input.now,
      })
      .onConflictDoUpdate({
        target: [workflowJobs.kind, workflowJobs.idempotencyKey],
        set: {
          status: "queued",
          attempts: 0,
          availableAt: input.now,
          lastError: null,
          updatedAt: input.now,
        },
        setWhere: inArray(workflowJobs.status, ["succeeded", "failed"]),
      });
  }
  if (web.length > 0) {
    log.warn("premium.doubleBilling.queued", { subscriptions: web.length });
  }
  return web.length;
}

/**
 * Finds every person the App Store has been paid for who also holds a web
 * subscription that can still bill, and queues the job for each. The
 * scheduled reconciliation runs it, so a crash between storing one side and
 * queueing the job is repaired on the next run.
 */
export async function sweepPremiumDoubleBilling(input: {
  readonly now: Date;
  readonly environment?: NodeJS.ProcessEnv;
  readonly limit?: number;
}): Promise<{ readonly people: number; readonly queued: number }> {
  const environment = input.environment ?? process.env;
  const database = getDatabase();
  const candidates = await database
    .selectDistinct({ personId: memberships.personId })
    .from(memberships)
    .innerJoin(membershipTiers, eq(memberships.tierId, membershipTiers.id))
    .innerJoin(
      appleSubscriptions,
      eq(appleSubscriptions.personId, memberships.personId),
    )
    .where(
      and(
        inArray(memberships.status, [...WEB_PREMIUM_BILLING_STATUSES]),
        isNull(membershipTiers.organizationId),
        inArray(membershipTiers.code, [...PLATFORM_MEMBERSHIP_TIER_CODES]),
        eq(appleSubscriptions.environment, realAppleEnvironment(environment)),
        eq(appleSubscriptions.status, "active"),
        isNull(appleSubscriptions.revokedAt),
        gt(appleSubscriptions.expiresAt, input.now),
      ),
    )
    .orderBy(asc(memberships.personId))
    .limit(Math.min(200, Math.max(1, input.limit ?? 50)));
  let queued = 0;
  for (const { personId } of candidates) {
    queued += await queuePremiumDoubleBillingCheck({
      personId,
      now: input.now,
      environment,
    });
  }
  return { people: candidates.length, queued };
}

/** Cancel now, no refund from the helper: the refund is made separately. */
const CANCEL_NOW: MembershipSubscriptionPolicy = {
  ...DEFAULT_MEMBERSHIP_SUBSCRIPTION_POLICY,
  cancellationTiming: "immediate",
  refundBehavior: "none",
};

function stringField(payload: Readonly<Record<string, unknown>>, key: string) {
  const value = payload[key];
  if (typeof value !== "string" || !value) {
    throw new Error(`Workflow payload is missing ${key}`);
  }
  return value;
}

function money(amountMinor: number, currency: string): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency.toUpperCase(),
  }).format(amountMinor / 100);
}

/**
 * The workflow job. Each step can be repeated after a crash at any point:
 *
 * 1. Decide, once: a `started` audit row is the commitment. Without one, the
 *    job does nothing unless the App Store is paid and the web subscription
 *    can still bill now.
 * 2. Refund the unused part of the web subscription's last paid period, as
 *    the processor quotes it for cancelling at the moment of the `started`
 *    row (so a repeat quotes the same amount), unless that payment has
 *    already been refunded in any part. Idempotency key per subscription.
 * 3. Cancel the web subscription now, unless the processor says it is
 *    already ended. Idempotency key per subscription.
 * 4. Record it as cancelled, tell the person (e-mail, idempotency key per
 *    subscription), write the `done` audit row.
 */
export async function resolvePremiumDoubleBilling(
  payload: Readonly<Record<string, unknown>>,
  now: Date,
  environment: NodeJS.ProcessEnv = process.env,
): Promise<"nothing_to_do" | "resolved"> {
  const membershipId = stringField(payload, "membershipId");
  const database = getDatabase();
  const markers = await database
    .select({ action: auditLog.action, createdAt: auditLog.createdAt })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.entityType, "membership"),
        eq(auditLog.entityId, membershipId),
        inArray(auditLog.action, [STARTED, DONE]),
      ),
    )
    .orderBy(asc(auditLog.createdAt));
  if (markers.some((marker) => marker.action === DONE)) return "nothing_to_do";
  const membership = (
    await database
      .select({
        id: memberships.id,
        personId: memberships.personId,
        status: memberships.status,
        stripeSubscriptionId: memberships.stripeSubscriptionId,
      })
      .from(memberships)
      .innerJoin(membershipTiers, eq(memberships.tierId, membershipTiers.id))
      .where(
        and(
          eq(memberships.id, membershipId),
          isNull(membershipTiers.organizationId),
          inArray(membershipTiers.code, [...PLATFORM_MEMBERSHIP_TIER_CODES]),
        ),
      )
      .limit(1)
  )[0];
  if (!membership?.stripeSubscriptionId) return "nothing_to_do";
  const subscriptionId = membership.stripeSubscriptionId;

  let started = markers.find((marker) => marker.action === STARTED);
  if (!started) {
    const canBill = (
      WEB_PREMIUM_BILLING_STATUSES as readonly string[]
    ).includes(membership.status);
    const apple = await paidAppleSubscription(
      membership.personId,
      now,
      environment,
      database,
    );
    if (!canBill || !apple) return "nothing_to_do";
    started = (
      await database
        .insert(auditLog)
        .values({
          actorType: "system",
          action: STARTED,
          entityType: "membership",
          entityId: membership.id,
          reason:
            "Premium is paid through the App Store and this web subscription could still bill: cancelling it now and refunding the unused part of its last paid period.",
          createdAt: now,
        })
        .returning({ action: auditLog.action, createdAt: auditLog.createdAt })
    )[0]!;
  }

  const key = `premium-web-cancel:${membership.id}`;
  const stripe = getStripeClient();
  const subscription = await stripe.subscriptions.retrieve(subscriptionId);
  const ended = ["canceled", "incomplete_expired"].includes(
    subscription.status,
  );

  let refundedMinor = 0;
  let currency = subscription.currency;
  if (!ended) {
    const invoiceId =
      typeof subscription.latest_invoice === "string"
        ? subscription.latest_invoice
        : subscription.latest_invoice?.id;
    const paid = invoiceId
      ? (
          await stripe.invoicePayments.list({
            invoice: invoiceId,
            status: "paid",
            limit: 10,
          })
        ).data.find(
          (payment) =>
            payment.payment.type === "payment_intent" &&
            Boolean(payment.amount_paid && payment.amount_paid > 0),
        )
      : undefined;
    const paymentIntentId =
      typeof paid?.payment.payment_intent === "string"
        ? paid.payment.payment_intent
        : paid?.payment.payment_intent?.id;
    if (paid && paymentIntentId) {
      const intent = await stripe.paymentIntents.retrieve(paymentIntentId, {
        expand: ["latest_charge"],
      });
      const charge =
        typeof intent.latest_charge === "string"
          ? await stripe.charges.retrieve(intent.latest_charge)
          : intent.latest_charge;
      currency = paid.currency ?? currency;
      if (charge && charge.amount_refunded > 0) {
        // Refunded already, by this job before a crash or by staff: never
        // refund the same payment a second time.
        refundedMinor = charge.amount_refunded;
      } else {
        const preview = await stripe.invoices.createPreview({
          subscription: subscriptionId,
          subscription_details: {
            cancel_now: true,
            proration_behavior: "create_prorations",
            proration_date: Math.floor(started.createdAt.getTime() / 1_000),
          },
        });
        const quoteMinor = Math.min(
          paid.amount_paid ?? 0,
          Math.max(0, -preview.total),
        );
        if (quoteMinor > 0) {
          await refundPayment({
            paymentIntentId,
            amountMinor: quoteMinor,
            reason: "duplicate",
            idempotencyKey: `${key}:refund`,
          });
          refundedMinor = quoteMinor;
        }
      }
    }
    await cancelMembershipSubscription({
      subscriptionId,
      policy: CANCEL_NOW,
      idempotencyKey: key,
      now,
    });
  }

  await database
    .update(memberships)
    .set({ status: "canceled", cancelAtPeriodEnd: false, updatedAt: now })
    .where(eq(memberships.id, membership.id));

  const person = await database.query.people.findFirst({
    columns: { email: true },
    where: eq(people.id, membership.personId),
  });
  let told = "no e-mail address on file";
  if (person?.email) {
    const refundLine =
      refundedMinor > 0
        ? `The unused part of its current period, ${money(refundedMinor, currency)}, is being refunded to the card you paid with. It usually shows within 5 to 10 days.`
        : "Nothing more will be charged there.";
    const result = await sendTransactionalEmail({
      to: person.email,
      subject: "Your Duna Premium was set up to bill twice: we fixed it",
      text: `You have Duna Premium through the App Store, and a Premium subscription on duna.coach was still set up to bill you as well.\n\nSo you are never charged twice, we have cancelled the duna.coach subscription. ${refundLine}\n\nYour Premium carries on through the App Store; you can manage it in your Apple Account's subscriptions on your iPhone. If you would rather be billed on duna.coach, cancel the App Store subscription there and subscribe again on duna.coach.`,
      idempotencyKey: `${key}:notice`,
    });
    if (result.configured && !result.sent) {
      throw new Error(result.reason ?? "Premium notice could not be sent.");
    }
    told = result.sent ? "told by e-mail" : "e-mail not configured";
  }

  await database.insert(auditLog).values({
    actorType: "system",
    action: DONE,
    entityType: "membership",
    entityId: membership.id,
    reason: `Web Premium cancelled because the App Store bills this account; refunded ${refundedMinor} minor units; person ${told}.`,
    createdAt: now,
  });
  log.info("premium.doubleBilling.resolved", {
    refunded: refundedMinor > 0,
  });
  return "resolved";
}
