import { hqHref } from "@duna/core/hq-routes";
import { ORGANIZATION_PLANS } from "@duna/core";
import { Chip, Notice } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { PageSection } from "@/components/shell/page-header";
import { ChangePlan, ManageBilling } from "@/components/settings/plan-forms";
import {
  billingSetup,
  loadPlan,
  settingsContext,
} from "@/components/settings/settings-data";
import {
  feePercent,
  formatDate,
  pendingPlan,
  subscriptionLabel,
  subscriptionNeedsAttention,
} from "@/components/settings/settings-model";
import { SettingsScreen } from "@/components/settings/settings-screen";
import { SettingsBlockState } from "@/components/settings/settings-states";

export const metadata: Metadata = { title: "Plan and billing" };

/**
 * Settings › Plan and billing (H-SETTINGS): the club's plan now, what it
 * costs and when it renews, then ONE way forward: change the plan (a
 * strong confirmation restating the price, then the payment provider's own
 * page) or, once paying, manage billing there. Only people with
 * `payments:read` see any of it; only `payments:write` may change it.
 * Without payment keys in this environment it says so instead.
 */
export default async function PlanPage({
  searchParams,
}: {
  readonly searchParams: Promise<{ billing?: string }>;
}) {
  const [{ billing }, context] = await Promise.all([
    searchParams,
    settingsContext(),
  ]);
  // The screen refuses the section before this read for anyone without
  // payments:read; loadPlan refuses again on its own.
  const plan =
    context.session.access === "operator" && context.canSeePlan
      ? await loadPlan()
      : undefined;
  const setup = billingSetup();
  return (
    <SettingsScreen
      askLabel="Plan and billing"
      askStarters={[
        "Which plan fits a club our size?",
        "When does our plan renew?",
        "What does the organisation fee cover?",
      ]}
      crumb="Plan and billing"
      description="What Duna costs your club, and how it is paid for"
      section="plan"
      title="Plan and billing"
    >
      {billing === "success" ? (
        <Notice role="status" title="Payment received" tone="positive">
          Your new plan starts as soon as the payment is confirmed. This page
          shows it once it has.
        </Notice>
      ) : billing === "cancelled" ? (
        <Notice role="status" title="Nothing changed" tone="info">
          You left the payment page before paying. Your plan is the same.
        </Notice>
      ) : null}
      {!plan ? null : plan.state !== "ok" ? (
        <SettingsBlockState
          loaded={plan}
          organization={context.organization}
          retryHref={hqHref("settingsPlan")}
          what="your club's plan"
        />
      ) : (
        <>
          <PageSection id="current" title="Your plan now">
            <dl className="st-facts">
              <div>
                <dt>Plan</dt>
                <dd>{ORGANIZATION_PLANS[plan.data.effectivePlan].name}</dd>
              </div>
              <div>
                <dt>Billing</dt>
                <dd>
                  <Chip
                    tone={
                      subscriptionNeedsAttention(
                        plan.data.planSubscriptionStatus,
                      )
                        ? "warning"
                        : ["active", "comped"].includes(
                              plan.data.planSubscriptionStatus,
                            )
                          ? "positive"
                          : "neutral"
                    }
                  >
                    {subscriptionLabel(plan.data.planSubscriptionStatus)}
                  </Chip>
                </dd>
              </div>
              {plan.data.planCurrentPeriodEndsAt ? (
                <div>
                  <dt>{plan.data.planCancelAtPeriodEnd ? "Ends" : "Renews"}</dt>
                  <dd className="td-num">
                    {formatDate(
                      plan.data.planCurrentPeriodEndsAt,
                      context.timeZone,
                    )}
                  </dd>
                </div>
              ) : null}
              <div>
                <dt>Organisation fee</dt>
                <dd>
                  <span className="td-num">
                    {feePercent(plan.data.commissionRateBps)}
                  </span>{" "}
                  of each sale, plus payment processing
                </dd>
              </div>
            </dl>
            {pendingPlan(plan.data) ? (
              <p className="st-quiet">{pendingPlan(plan.data)}</p>
            ) : null}
          </PageSection>
          {plan.data.planSubscriptionStatus === "comped" ? (
            <p className="st-quiet">
              Duna gives your club this plan. There is nothing to pay.
            </p>
          ) : plan.data.billingPortalAvailable ? (
            <PageSection id="billing" title="Change or cancel">
              <ManageBilling
                canChange={
                  context.canChangePlan && context.capabilities.billingPortal
                }
                configured={setup.configured}
                organization={context.organization}
              />
            </PageSection>
          ) : (
            <PageSection id="change" title="Change plan">
              <ChangePlan
                canChange={
                  context.canChangePlan && context.capabilities.planCheckout
                }
                currency={plan.data.currency}
                current={plan.data.effectivePlan}
                organization={context.organization}
                prices={setup.prices}
              />
            </PageSection>
          )}
        </>
      )}
    </SettingsScreen>
  );
}
