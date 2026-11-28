"use client";

import {
  ORGANIZATION_PLANS,
  ORGANIZATION_VIDEO_ADD_ONS,
  formatMoney,
  type OrganizationPlanId,
} from "@duna/core";
import { report } from "@duna/observability";
import {
  Button,
  Checkbox,
  Field,
  NotConfigured,
  NumberInput,
  RadioGroup,
  RadioOption,
  Segmented,
  useAction,
  useConfirm,
} from "@duna/ui/tideline";
import { useState } from "react";
import {
  openBillingAction,
  startPlanCheckoutAction,
} from "@/app/(next)/(hq)/settings/actions";
import {
  type BillingInterval,
  clampPacks,
  extrasSummary,
  type PaidPlanId,
  paidPlans,
  planPrice,
} from "./settings-model";
import { failureMessage, unwrap } from "./settings-result";

/** Leaves HQ for the payment provider's own page (a hand-off, never a form here). */
function goTo(url: string) {
  window.location.assign(url);
}

/**
 * Change the club's plan: choose a plan and how often to pay, optionally
 * add video, then ONE primary action. A strong confirmation restates the
 * plan, the price and the extras before the person leaves for the payment
 * page, where nothing is charged until they confirm. Card details are only
 * ever typed on that page.
 */
export function ChangePlan({
  current,
  currency,
  canChange,
  prices,
  organization,
}: {
  readonly current: OrganizationPlanId;
  readonly currency: string;
  readonly canChange: boolean;
  readonly prices: Readonly<
    Record<`${PaidPlanId}:${BillingInterval}`, boolean>
  >;
  readonly organization: string;
}) {
  const confirm = useConfirm();
  const firstOther = paidPlans.find((plan) => plan !== current) ?? paidPlans[0];
  const [plan, setPlan] = useState<PaidPlanId>(firstOther!);
  const [interval, setBillingInterval] = useState<BillingInterval>("month");
  const [uploadPacks, setUploadPacks] = useState(0);
  const [livePacks, setLivePacks] = useState(0);
  const [payAsYouGo, setPayAsYouGo] = useState(false);
  const choice = { plan, interval, uploadPacks, livePacks, payAsYouGo };
  const priceReady = prices[`${plan}:${interval}`];
  const anyPriceReady = Object.values(prices).some(Boolean);
  const disabled = !canChange || !priceReady;
  const name = ORGANIZATION_PLANS[plan].name;
  const price = planPrice(plan, interval, currency);

  const start = () =>
    void confirm
      .run({
        tier: "strong",
        title: `Move ${organization} to the ${name} plan?`,
        description:
          "You finish on a secure payment page. Nothing is charged until you confirm there.",
        amount: price,
        scope: `${name} plan, paid ${interval === "year" ? "yearly" : "monthly"}. Extras: ${extrasSummary(
          choice,
          currency,
        )}.`,
        consequence:
          "The new plan starts once its first payment goes through, and renews until you cancel it.",
        verb: `Continue to pay for ${name}`,
        cancelLabel: "Keep the current plan",
        agentConfirm: `Opens the payment page for the ${name} plan at ${price}`,
        perform: async ({ idempotencyKey }) =>
          unwrap(await startPlanCheckoutAction({ choice, idempotencyKey })),
        report,
      })
      .then((outcome) => {
        if (outcome.status === "done") goTo(outcome.result.url);
      });

  return (
    <div className="st-form">
      {!anyPriceReady ? (
        <NotConfigured
          canSetUp={false}
          compact
          feature="Paying for a plan"
          needs="the plan prices and payment keys for this environment"
          owner="Duna support"
        />
      ) : null}
      <Field label="Plan">
        <RadioGroup
          aria-label="Plan"
          className="st-plans"
          disabled={!canChange}
          onValueChange={(value) => {
            if (value === "small-club" || value === "club") setPlan(value);
          }}
          value={plan}
        >
          {paidPlans.map((id) => {
            const definition = ORGANIZATION_PLANS[id];
            return (
              <RadioOption
                description={
                  <>
                    <span className="st-plan__price td-num">
                      {planPrice(id, interval, currency)}
                    </span>
                    <span className="st-plan__tagline">
                      {definition.tagline}
                    </span>
                    <span className="st-plan__features">
                      {definition.features.slice(0, 4).join(" · ")}
                    </span>
                  </>
                }
                key={id}
                label={
                  id === current
                    ? `${definition.name} (your plan now)`
                    : definition.name
                }
                value={id}
              />
            );
          })}
        </RadioGroup>
      </Field>
      <Field label="Pay">
        <Segmented
          aria-label="How often to pay"
          disabled={!canChange}
          onValueChange={(value) => {
            if (value === "month" || value === "year")
              setBillingInterval(value);
          }}
          options={[
            { value: "month", label: "Monthly" },
            { value: "year", label: "Yearly" },
          ]}
          value={interval}
        />
      </Field>
      <details className="st-extras">
        <summary>Video extras (optional)</summary>
        <div className="st-extras__body">
          <Field
            hint={`${formatMoney(
              ORGANIZATION_VIDEO_ADD_ONS.upload.monthlyPriceMinor,
              currency,
            )} a month each`}
            label={`Packs of ${ORGANIZATION_VIDEO_ADD_ONS.upload.hours} upload hours`}
          >
            <NumberInput
              disabled={!canChange}
              max={100}
              min={0}
              onValueChange={(value) => setUploadPacks(clampPacks(value))}
              value={uploadPacks}
            />
          </Field>
          <Field
            hint={`${formatMoney(
              ORGANIZATION_VIDEO_ADD_ONS.live.monthlyPriceMinor,
              currency,
            )} a month each`}
            label={`Packs of ${ORGANIZATION_VIDEO_ADD_ONS.live.hours} live hours`}
          >
            <NumberInput
              disabled={!canChange}
              max={100}
              min={0}
              onValueChange={(value) => setLivePacks(clampPacks(value))}
              value={livePacks}
            />
          </Field>
          <Checkbox
            checked={payAsYouGo}
            description="Video beyond the plan and packs is billed as it is used, instead of stopping."
            disabled={!canChange}
            label="Bill extra video as used"
            onCheckedChange={(checked) => setPayAsYouGo(checked === true)}
          />
        </div>
      </details>
      {canChange ? (
        <div className="st-actions">
          {!priceReady && anyPriceReady ? (
            <p className="st-quiet">
              {`The ${name} plan can't be paid ${interval === "year" ? "yearly" : "monthly"} here yet. Choose the other option or ask Duna support.`}
            </p>
          ) : null}
          <Button disabled={disabled} onClick={start} variant="primary">
            Continue to payment
          </Button>
        </div>
      ) : (
        <p className="st-quiet">
          Only an owner of {organization} can change the plan.
        </p>
      )}
      {confirm.dialog}
    </div>
  );
}

/**
 * The club already pays for a plan: changing or cancelling it happens on the
 * payment provider's own billing page, which this opens.
 */
export function ManageBilling({
  canChange,
  configured,
  organization,
}: {
  readonly canChange: boolean;
  readonly configured: boolean;
  readonly organization: string;
}) {
  const open = useAction(async () => unwrap(await openBillingAction()), {
    onSuccess: (result) => goTo(result.url),
    messages: {
      error: (error) =>
        failureMessage(error, "The billing page didn't open. Try again."),
    },
    report,
  });
  if (!configured) {
    return (
      <NotConfigured
        canSetUp={false}
        compact
        feature="Managing the plan"
        needs="payment keys for this environment"
        owner="Duna support"
      />
    );
  }
  if (!canChange) {
    return (
      <p className="st-quiet">
        Only an owner of {organization} can change or cancel the plan.
      </p>
    );
  }
  return (
    <div className="st-form">
      <p className="st-lead">
        Change the plan, update the card, see invoices or cancel on the secure
        billing page. You come back here when you are done.
      </p>
      <div className="st-actions">
        <Button {...open.buttonProps} variant="primary">
          Open the billing page
        </Button>
      </div>
    </div>
  );
}
