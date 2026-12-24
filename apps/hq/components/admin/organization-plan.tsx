"use client";
import {
  Button,
  Checkbox,
  Chip,
  Field,
  Input,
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
  return (
    <section className="adm-card">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Plan + subscription</span>
          <h2>Organization plan</h2>
          <p>
            Comp any plan, or let card billing decide. A card already on file
            changes only when you also update billing.
          </p>
        </div>
        <Chip
          tone={
            policy.source === "admin-assigned" && !policy.comped
              ? "warning"
              : "positive"
          }
        >
          {planName(policy.effectivePlan)} ·{" "}
          {policy.comped ? "comped" : policy.source.replaceAll("-", " ")}
        </Chip>
      </header>

      <dl>
        <div>
          <dt>Effective access</dt>
          <dd>{planName(policy.effectivePlan)}</dd>
        </div>
        <div>
          <dt>Billing plan</dt>
          <dd>{planName(policy.configuredPlan)}</dd>
        </div>
        <div>
          <dt>Subscription</dt>
          <dd>{policy.subscriptionStatus.replaceAll("_", " ")}</dd>
        </div>
        <div>
          <dt>Last Duna discount</dt>
          <dd>
            {policy.discount
              ? `${policy.discount.percentBps / 100}% · ${
                  policy.discount.duration === "repeating"
                    ? `${policy.discount.months} months`
                    : policy.discount.duration
                }`
              : "No Duna discount recorded"}
          </dd>
        </div>
      </dl>

      {!canManage ? (
        <p>
          Super Admin access is required to change plan access or Stripe
          billing.
        </p>
      ) : (
        <form action={action}>
          <input
            name="organizationId"
            type="hidden"
            value={policy.organizationId}
          />

          <fieldset>
            <legend>Who controls access?</legend>
            <label>
              <input
                checked={accessMode === "admin-assigned"}
                name="accessMode"
                onChange={() => setAccessMode("admin-assigned")}
                type="radio"
                value="admin-assigned"
              />
              <span className="adm-choice">
                <strong>Comped by Duna</strong>
                <small>
                  The club gets the plan you pick and pays nothing for it, until
                  you change this. Card billing can&apos;t turn it off.
                </small>
              </span>
            </label>
            <label>
              <input
                checked={accessMode === "billing-managed"}
                name="accessMode"
                onChange={() => setAccessMode("billing-managed")}
                type="radio"
                value="billing-managed"
              />
              <span className="adm-choice">
                <strong>Follow card billing</strong>
                <small>
                  Ends the comp; paid access requires an active or trialing
                  subscription.
                </small>
              </span>
            </label>
          </fieldset>

          <fieldset className="adm-grid">
            <legend>Choose plan</legend>
            {ORGANIZATION_PLAN_IDS.map((planId) => {
              const plan = ORGANIZATION_PLANS[planId];
              const selected = selectedPlan === planId;
              return (
                <label data-selected={selected ? "" : undefined} key={plan.id}>
                  <input
                    checked={selected}
                    name="plan"
                    onChange={() => {
                      setSelectedPlan(plan.id);
                      if (plan.id === "coach") {
                        setSynchronizeStripe(false);
                        setDiscountMode("preserve");
                      }
                    }}
                    type="radio"
                    value={plan.id}
                  />
                  <span className="adm-choice">
                    <strong>{plan.productName}</strong>
                    <span>
                      <span className="adm-figure">
                        {money(plan.monthlyPriceMinor)}
                      </span>{" "}
                      <small>a month</small>
                    </span>
                    <small>
                      {plan.id === "coach"
                        ? "No software subscription"
                        : `${money(plan.annualPriceMinor)} with annual prepay`}
                    </small>
                    <small>
                      {plan.defaultCommissionBps / 100}% organization fee,{" "}
                      {plan.monthlyUploadSeconds / 3600} upload hours,{" "}
                      {plan.monthlyLiveSeconds / 3600} live hours
                    </small>
                  </span>
                </label>
              );
            })}
          </fieldset>

          <section>
            <header>
              <div>
                <span className="adm-choice">
                  <strong>Billing subscription</strong>
                  <small>
                    {policy.hasStripeSubscription
                      ? `${policy.interval ?? "Current"} billing · ${policy.stripeSyncStatus.replaceAll("-", " ")}`
                      : "No billing subscription is connected"}
                  </small>
                </span>
              </div>
              <Checkbox
                checked={synchronizeStripe}
                disabled={!stripeEligible}
                name="synchronizeStripe"
                onCheckedChange={(next) => {
                  const checked = next === true;
                  setSynchronizeStripe(checked);
                  if (!checked) setDiscountMode("preserve");
                }}
                value="true"
                label="Update billing"
                description="Plan change takes effect without a mid-cycle proration."
              />
            </header>
            {accessMode === "admin-assigned" &&
            ["active", "trialing", "past_due"].includes(
              policy.subscriptionStatus,
            ) &&
            policy.hasStripeSubscription &&
            !(synchronizeStripe && discountMode === "apply") ? (
              <p role="status">
                This club&apos;s card is still charged. To stop that, tick
                Update billing and apply 100% off, forever.
              </p>
            ) : null}
            {synchronizeStripe && (
              <div>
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
                      <p>
                        First-X-month discounts are disabled for annual prepay
                        so a month-based coupon cannot accidentally discount a
                        full yearly invoice. Use Next invoice or Forever.
                      </p>
                    )}
                  </>
                )}
              </div>
            )}
            {!synchronizeStripe && (
              <input name="discountMode" type="hidden" value="preserve" />
            )}
            {policy.stripeSyncError && <p>{policy.stripeSyncError}</p>}
          </section>

          <Field label="Audit reason">
            <Textarea
              maxLength={500}
              minLength={10}
              name="reason"
              placeholder="Why this organization needs this access or billing change"
              required
              rows={3}
            />
          </Field>
          <Checkbox
            name="confirmed"
            required
            value="true"
            label={
              <>
                I reviewed the access source, plan, and any Stripe discount. I
                understand a Stripe sync changes the customer&apos;s real
                subscription.
              </>
            }
          />
          <footer>
            <FormNotice state={state} />
            <Button disabled={pending} type="submit" variant="primary">
              {pending
                ? "Applying…"
                : synchronizeStripe
                  ? "Apply access + billing change"
                  : accessMode === "admin-assigned"
                    ? `Comp ${planName(selectedPlan)}`
                    : "Follow card billing"}
            </Button>
          </footer>
        </form>
      )}
    </section>
  );
}
