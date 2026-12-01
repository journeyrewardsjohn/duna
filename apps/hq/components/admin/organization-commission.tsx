"use client";
import {
  Button,
  Checkbox,
  Chip,
  Field,
  Input,
  Textarea,
} from "@duna/ui/tideline";
import type { AdminOrganizationDetail } from "@duna/api";
import { useActionState } from "react";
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
  return (
    <section className="adm-card">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Commercial policy</span>
          <h2>Organization transaction fee</h2>
        </div>
        <span>{policy.rateBps / 100}%</span>
      </header>

      <div>
        <dl>
          <div>
            <dt>Configured plan</dt>
            <dd>{billing.configuredPlan.replaceAll("-", " ")}</dd>
          </div>
          <div>
            <dt>Effective plan</dt>
            <dd>{billing.effectivePlan.replaceAll("-", " ")}</dd>
          </div>
          <div>
            <dt>Billing</dt>
            <dd>{billing.subscriptionStatus.replaceAll("_", " ")}</dd>
          </div>
          <div>
            <dt>Fee source</dt>
            <dd>{policy.source.replace("-", " ")}</dd>
          </div>
        </dl>
        <aside>
          <Chip
            tone={
              policy.stripeSyncStatus === "synced"
                ? "positive"
                : policy.stripeSyncStatus === "failed"
                  ? "danger"
                  : "warning"
            }
          >
            Stripe metadata {policy.stripeSyncStatus}
          </Chip>
          <p>
            Duna calculates the fee from this saved policy for every connected
            payment. Stripe account metadata mirrors it for operations; each
            payment&apos;s application fee is authoritative.
          </p>
          {policy.stripeSyncError && <small>{policy.stripeSyncError}</small>}
        </aside>
      </div>

      {!canManage && (
        <p>
          Super Admin access is required to change or synchronize this policy.
        </p>
      )}
      {canManage && (
        <form action={action}>
          <input
            name="organizationId"
            type="hidden"
            value={policy.organizationId}
          />
          <fieldset>
            <legend>Fee rule</legend>
            <label>
              <input
                defaultChecked={policy.source === "plan-default"}
                name="usePlanDefault"
                type="radio"
                value="true"
              />
              <span>
                <strong>Use plan default</strong>
                <small>
                  {policy.defaultRateBps / 100}% for the effective plan
                </small>
              </span>
            </label>
            <label>
              <input
                defaultChecked={policy.source === "admin-override"}
                name="usePlanDefault"
                type="radio"
                value="false"
              />
              <span>
                <strong>Custom override</strong>
                <small>Applies to all card transaction subtotals</small>
              </span>
            </label>
          </fieldset>
          <Field label="Override percentage">
            <Input
              defaultValue={String(
                (policy.overrideRateBps ?? policy.rateBps) / 100,
              )}
              max="25"
              min="0"
              name="overridePercent"
              step="0.01"
              type="number"
            />
          </Field>
          <Field label="Audit reason">
            <Textarea
              maxLength={500}
              minLength={10}
              name="reason"
              placeholder="Why this organization needs a different commercial policy"
              required
              rows={3}
            />
          </Field>
          <Checkbox
            name="confirmed"
            value="true"
            label="I reviewed the effective rate and understand it will apply to new Stripe Connect payments."
          />
          <footer>
            <FormNotice state={state} />
            <Button disabled={pending} type="submit" variant="primary">
              {pending ? "Saving policy…" : "Save and sync policy"}
            </Button>
          </footer>
        </form>
      )}
    </section>
  );
}
