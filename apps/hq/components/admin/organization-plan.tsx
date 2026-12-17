"use client";
import {
  Button,
  Checkbox,
  ChoiceCardGroup,
  Chip,
  Field,
  Input,
  Notice,
  PriceChoiceCard,
  RadioGroup,
  RadioOption,
  Select,
  Textarea,
} from "@duna/ui/tideline";
import type { AdminOrganizationDetail } from "@duna/api";
import {
  ORGANIZATION_PLAN_IDS,
  ORGANIZATION_PLANS,
  type OrganizationPlanId,
} from "@duna/core";
import { useActionState, useState } from "react";
import {
  updateOrganizationPlanPolicyAction,
  type OrganizationPlanActionState,
} from "./tool-actions";
import { FormNotice } from "./tool-parts";
const initialState: OrganizationPlanActionState = {
  status: "idle",
  message: "",
};
function money(amountMinor: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(amountMinor / 100);
}
function planName(plan: OrganizationPlanId): string {
  return ORGANIZATION_PLANS[plan].productName;
}
export function OrganizationPlanControls({
  billing,
  canManage,
}: {
  readonly billing: AdminOrganizationDetail["billing"];
  readonly canManage: boolean;
}) {
  const policy = billing.planPolicy;
  const [state, action, pending] = useActionState(
    updateOrganizationPlanPolicyAction,
    initialState,
  );
  const [accessMode, setAccessMode] = useState<
    "admin-assigned" | "billing-managed"
  >(policy.adminPlanOverride ? "admin-assigned" : "billing-managed");
  const [selectedPlan, setSelectedPlan] = useState<OrganizationPlanId>(
    policy.adminPlanOverride ?? policy.effectivePlan,
  );
  const [synchronizeStripe, setSynchronizeStripe] = useState(false);
  const [discountMode, setDiscountMode] = useState<
    "preserve" | "clear" | "apply"
  >("preserve");
  const [discountDuration, setDiscountDuration] = useState<
    "once" | "repeating" | "forever"
  >(
    policy.interval === "year" && policy.discount?.duration === "repeating"
      ? "once"
      : (policy.discount?.duration ?? "once"),
  );
  const stripeEligible =
    policy.hasStripeSubscription && selectedPlan !== "coach";
  const discountLabel = policy.discount
    ? `${policy.discount.percentBps / 100}% · ${
        policy.discount.duration === "repeating"
          ? `${policy.discount.months} months`
          : policy.discount.duration
      }`
    : "None recorded";
  return (
    <section className="adm-card" aria-labelledby="organization-plan-title">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Plan + subscription</span>
          <h2 id="organization-plan-title">Organization plan</h2>
          <p className="adm-quiet">
            Assign Duna access now. You can also update the club&apos;s billing
            plan and discount to match.
          </p>
        </div>
        <Chip
          kind="status"
          tone={policy.source === "admin-assigned" ? "warning" : "positive"}
        >
          {policy.source === "admin-assigned"
            ? "Assigned by Super Admin"
            : "Follows billing"}
        </Chip>
      </header>

      <dl aria-label="Current plan" className="adm-facts">
        <div>
          <dt className="td-meta">Access today</dt>
          <dd>{planName(policy.effectivePlan)}</dd>
        </div>
        <div>
          <dt className="td-meta">Billing plan</dt>
          <dd>{planName(policy.configuredPlan)}</dd>
        </div>
        <div>
          <dt className="td-meta">Subscription</dt>
          <dd>{policy.subscriptionStatus.replaceAll("_", " ")}</dd>
        </div>
        <div>
          <dt className="td-meta">Discount</dt>
          <dd>{discountLabel}</dd>
        </div>
      </dl>

      {!canManage ? (
        <p className="adm-quiet">
          Super Admin access is required to change plan access or billing.
        </p>
      ) : (
        <form action={action} className="adm-form">
          <input
            name="organizationId"
            type="hidden"
            value={policy.organizationId}
          />
          <input name="accessMode" type="hidden" value={accessMode} />
          <input name="plan" type="hidden" value={selectedPlan} />

          <div className="adm-stack">
            <h3 className="td-meta" id="organization-plan-access">
              Who controls access?
            </h3>
            <RadioGroup
              aria-labelledby="organization-plan-access"
              onValueChange={(value) =>
                setAccessMode(
                  value === "admin-assigned"
                    ? "admin-assigned"
                    : "billing-managed",
                )
              }
              value={accessMode}
            >
              <RadioOption
                description="Keeps this plan on even if the club's card payments lapse."
                label="Super Admin assigns it"
                value="admin-assigned"
              />
              <RadioOption
                description="Removes any Super Admin override. Paid access needs an active or trial subscription."
                label="Follow card billing"
                value="billing-managed"
              />
            </RadioGroup>
          </div>

          <div className="adm-stack">
            <h3 className="td-meta" id="organization-plan-choice">
              Plan
            </h3>
            <ChoiceCardGroup
              aria-labelledby="organization-plan-choice"
              columns={ORGANIZATION_PLAN_IDS.length}
              onValueChange={(value) => {
                const next = ORGANIZATION_PLAN_IDS.find((id) => id === value);
                if (!next) return;
                setSelectedPlan(next);
                if (next === "coach") {
                  setSynchronizeStripe(false);
                  setDiscountMode("preserve");
                }
              }}
              value={selectedPlan}
            >
              {ORGANIZATION_PLAN_IDS.map((planId) => {
                const plan = ORGANIZATION_PLANS[planId];
                return (
                  <PriceChoiceCard
                    key={plan.id}
                    meta={`${plan.defaultCommissionBps / 100}% fee · ${
                      plan.monthlyUploadSeconds / 3600
                    } upload h · ${plan.monthlyLiveSeconds / 3600} live h`}
                    price={money(plan.monthlyPriceMinor)}
                    title={plan.productName}
                    unit={
                      plan.id === "coach"
                        ? "no subscription"
                        : `/ month · ${money(plan.annualPriceMinor)} a year`
                    }
                    value={plan.id}
                  />
                );
              })}
            </ChoiceCardGroup>
          </div>

          <div className="adm-stack">
            <Checkbox
              checked={synchronizeStripe}
              description={
                policy.hasStripeSubscription
                  ? `${policy.interval === "year" ? "Annual" : "Monthly"} billing · ${policy.stripeSyncStatus.replaceAll("-", " ")}. The change applies without a mid-cycle charge.`
                  : "This club has no billing subscription yet. It must check out before billing can change."
              }
              disabled={!stripeEligible}
              label="Also update the club's billing"
              name="synchronizeStripe"
              onCheckedChange={(next) => {
                const checked = next === true;
                setSynchronizeStripe(checked);
                if (!checked) setDiscountMode("preserve");
              }}
              value="true"
            />
            {selectedPlan === "coach" ? (
              <p className="adm-quiet">
                Free is access only, not a billing price. To give a paid plan
                free, choose Club or Scale and apply 100% off.
              </p>
            ) : null}
            {synchronizeStripe ? (
              <div className="adm-fields">
                <Field label="Discount action">
                  <Select
                    name="discountMode"
                    onValueChange={(value) =>
                      setDiscountMode(
                        (value ?? "") as "preserve" | "clear" | "apply",
                      )
                    }
                    value={discountMode}
                    options={[
                      {
                        value: "preserve",
                        label: "Keep current billing discount",
                      },
                      { value: "apply", label: "Apply a new discount" },
                      { value: "clear", label: "Remove billing discounts" },
                    ]}
                  />
                </Field>
                {discountMode === "apply" && (
                  <>
                    <Field label="Percent off">
                      <Input
                        defaultValue={String(
                          policy.discount?.percentBps
                            ? policy.discount.percentBps / 100
                            : 100,
                        )}
                        max="100"
                        min="0.01"
                        name="discountPercent"
                        required
                        step="0.01"
                        type="number"
                      />
                    </Field>
                    <Field label="Duration">
                      <Select
                        name="discountDuration"
                        onValueChange={(value) =>
                          setDiscountDuration(
                            (value ?? "") as "once" | "repeating" | "forever",
                          )
                        }
                        value={discountDuration}
                        options={[
                          { value: "once", label: "Next invoice" },
                          {
                            value: "repeating",
                            label: "First X months",
                            disabled: policy.interval === "year",
                          },
                          { value: "forever", label: "Forever" },
                        ]}
                      />
                    </Field>
                    {discountDuration === "repeating" && (
                      <Field label="Number of months">
                        <Input
                          defaultValue={String(policy.discount?.months ?? 3)}
                          max="36"
                          min="1"
                          name="discountMonths"
                          required
                          type="number"
                        />
                      </Field>
                    )}
                    {policy.interval === "year" && (
                      <p className="adm-quiet adm-wide">
                        Annual plans can't take a month-based discount, so it
                        can't discount a whole year by mistake. Use Next invoice
                        or Forever.
                      </p>
                    )}
                  </>
                )}
              </div>
            ) : (
              <input name="discountMode" type="hidden" value="preserve" />
            )}
            {policy.stripeSyncError ? (
              <Notice tone="danger">{policy.stripeSyncError}</Notice>
            ) : null}
          </div>

          <Field label="Reason for the audit log">
            <Textarea
              maxLength={500}
              minLength={10}
              name="reason"
              placeholder="Why this club needs this access or billing change"
              required
              rows={3}
            />
          </Field>
          <Checkbox
            name="confirmed"
            required
            value="true"
            label="I've checked the access, plan and any discount. Updating billing changes the club's real subscription."
          />
          <div className="adm-actions">
            <FormNotice state={state} />
            <Button disabled={pending} type="submit" variant="primary">
              {pending
                ? "Applying…"
                : synchronizeStripe
                  ? "Apply access and billing"
                  : accessMode === "admin-assigned"
                    ? "Assign plan"
                    : "Follow card billing"}
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
