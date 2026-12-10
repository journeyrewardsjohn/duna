"use client";
import {
  Button,
  Checkbox,
  Chip,
  Field,
  Input,
  Notice,
  RadioGroup,
  RadioOption,
  Textarea,
} from "@duna/ui/tideline";
import type { AdminOrganizationDetail } from "@duna/api";
import { useActionState, useState } from "react";
import {
  updateOrganizationCommissionAction,
  type OrganizationCommissionActionState,
} from "./tool-actions";
import { FormNotice } from "./tool-parts";
const initialState: OrganizationCommissionActionState = {
  status: "idle",
  message: "",
};
export function OrganizationCommissionControls({
  billing,
  canManage,
}: {
  readonly billing: AdminOrganizationDetail["billing"];
  readonly canManage: boolean;
}) {
  const [state, action, pending] = useActionState(
    updateOrganizationCommissionAction,
    initialState,
  );
  const policy = billing.commission;
  const [usePlanDefault, setUsePlanDefault] = useState(
    policy.source !== "admin-override",
  );
  const plan = (value: string) => value.replaceAll("-", " ");
  return (
    <section className="adm-card" aria-labelledby="org-fee-title">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Commercial policy</span>
          <h2 id="org-fee-title">Organization transaction fee</h2>
          <p className="adm-quiet">
            Duna takes this fee from every card payment the club receives.
          </p>
        </div>
        <Chip kind="metric" value={`${policy.rateBps / 100}%`}>
          fee
        </Chip>
      </header>

      <dl aria-label="Fee policy" className="adm-facts">
        <div>
          <dt className="td-meta">Billing plan</dt>
          <dd>{plan(billing.configuredPlan)}</dd>
        </div>
        <div>
          <dt className="td-meta">Access today</dt>
          <dd>{plan(billing.effectivePlan)}</dd>
        </div>
        <div>
          <dt className="td-meta">Subscription</dt>
          <dd>{billing.subscriptionStatus.replaceAll("_", " ")}</dd>
        </div>
        <div>
          <dt className="td-meta">Fee source</dt>
          <dd>
            {policy.source === "admin-override"
              ? "Custom rate"
              : "Plan default"}
          </dd>
        </div>
        <div>
          <dt className="td-meta">Payment account</dt>
          <dd>
            <Chip
              kind="status"
              tone={
                policy.stripeSyncStatus === "synced"
                  ? "positive"
                  : policy.stripeSyncStatus === "failed"
                    ? "danger"
                    : "warning"
              }
            >
              {policy.stripeSyncStatus === "synced"
                ? "In sync"
                : policy.stripeSyncStatus}
            </Chip>
          </dd>
        </div>
      </dl>
      {policy.stripeSyncError ? (
        <Notice tone="danger">{policy.stripeSyncError}</Notice>
      ) : null}

      {!canManage ? (
        <p className="adm-quiet">
          Super Admin access is required to change this fee.
        </p>
      ) : (
        <form action={action} className="adm-form">
          <input
            name="organizationId"
            type="hidden"
            value={policy.organizationId}
          />
          <input
            name="usePlanDefault"
            type="hidden"
            value={usePlanDefault ? "true" : "false"}
          />
          <div className="adm-stack">
            <h3 className="td-meta" id="org-fee-rule">
              Fee rule
            </h3>
            <RadioGroup
              aria-labelledby="org-fee-rule"
              onValueChange={(value) => setUsePlanDefault(value === "plan")}
              value={usePlanDefault ? "plan" : "custom"}
            >
              <RadioOption
                description={`${policy.defaultRateBps / 100}% on the club's current plan.`}
                label="Use the plan's fee"
                value="plan"
              />
              <RadioOption
                description="Applies to every card payment's subtotal."
                label="Set a custom fee"
                value="custom"
              />
            </RadioGroup>
          </div>
          {usePlanDefault ? null : (
            <Field label="Custom fee (%)">
              <Input
                defaultValue={String(
                  (policy.overrideRateBps ?? policy.rateBps) / 100,
                )}
                max="25"
                min="0"
                name="overridePercent"
                required
                step="0.01"
                type="number"
              />
            </Field>
          )}
          <Field label="Reason for the audit log">
            <Textarea
              maxLength={500}
              minLength={10}
              name="reason"
              placeholder="Why this club needs a different fee"
              required
              rows={3}
            />
          </Field>
          <Checkbox
            name="confirmed"
            required
            value="true"
            label="I've checked the fee. It applies to the club's new card payments."
          />
          <div className="adm-actions">
            <FormNotice state={state} />
            <Button disabled={pending} type="submit" variant="primary">
              {pending ? "Saving…" : "Save fee"}
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
