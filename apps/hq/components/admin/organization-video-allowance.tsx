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
import type { AdminOrganizationDetail, VideoAllowanceGrant } from "@duna/api";
import { useActionState } from "react";
import {
  grantOrganizationVideoAllowanceAction,
  revokeOrganizationVideoAllowanceAction,
  type OrganizationVideoAllowanceActionState,
} from "./tool-actions";
import { FormNotice } from "./tool-parts";
const initialState: OrganizationVideoAllowanceActionState = {
  status: "idle",
  message: "",
};
function hours(seconds: number): string {
  return (seconds / 3600).toLocaleString("en-US", {
    maximumFractionDigits: 2,
  });
}
function date(value: string): string {
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(value));
}
function ActionNotice({
  state,
}: {
  readonly state: OrganizationVideoAllowanceActionState;
}) {
  return <FormNotice state={state} />;
}
function AllowanceGrantRow({
  canManage,
  grant,
  organizationId,
}: {
  readonly canManage: boolean;
  readonly grant: VideoAllowanceGrant;
  readonly organizationId: string;
}) {
  const [state, action, pending] = useActionState(
    revokeOrganizationVideoAllowanceAction,
    initialState,
  );
  return (
    <article>
      <div>
        <span>{grant.targetType === "organization" ? null : null}</span>
        <div>
          <strong>{grant.targetName}</strong>
          <small>
            {hours(grant.uploadSeconds)} upload hours ·{" "}
            {hours(grant.liveSeconds)} live hours
          </small>
          <small>
            {grant.cadence === "recurring"
              ? "Every month until revoked"
              : `Through ${date(grant.endsAt!)}`}{" "}
            · {grant.reason}
          </small>
        </div>
      </div>
      <Chip tone={grant.active ? "positive" : "neutral"}>
        {grant.active ? "Active" : grant.revokedAt ? "Revoked" : "Expired"}
      </Chip>
      {grant.active && canManage && (
        <form action={action}>
          <input
            name="scopeOrganizationId"
            type="hidden"
            value={organizationId}
          />
          <input name="grantId" type="hidden" value={grant.id} />
          <Input
            aria-label={`Reason to revoke video hours for ${grant.targetName}`}
            minLength={10}
            name="reason"
            placeholder="Why these extra hours are ending"
            required
          />
          <Checkbox label="Confirm" name="confirmed" required value="true" />
          <Button disabled={pending} type="submit" variant="secondary">
            {pending ? "Revoking…" : "Revoke"}
          </Button>
          <ActionNotice state={state} />
        </form>
      )}
    </article>
  );
}
export function OrganizationVideoAllowanceControls({
  detail,
}: {
  readonly detail: AdminOrganizationDetail;
}) {
  const [state, action, pending] = useActionState(
    grantOrganizationVideoAllowanceAction,
    initialState,
  );
  const allowance = detail.videoAllowance;
  const canManage = detail.canManageCommission;
  return (
    <section className="adm-card">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Video allowances</span>
          <h2>Upload + live-stream hours</h2>
          <p>
            Add temporary or recurring hours to the shared organization pool or
            to an individual member&apos;s personal studio.
          </p>
        </div>
        <Chip tone={allowance.payAsYouGo ? "positive" : "neutral"}>
          {allowance.payAsYouGo
            ? "Pay as you go enabled"
            : "Monthly limits enforced"}
        </Chip>
      </header>

      <div>
        <div>
          <strong>Usage follows the workspace where capture starts.</strong>
          <p>
            A member uploading or streaming inside {detail.organization.name}{" "}
            uses the organization&apos;s shared pool. The same person using
            their Personal Studio uses their individual allowance. Membership
            alone never charges both pools.
          </p>
        </div>
      </div>

      <div>
        <article>
          <span>
            <small>Upload allowance this month</small>
            <strong>{hours(allowance.totalUploadSeconds)} hours</strong>
          </span>
          <small>
            {hours(allowance.baseUploadSeconds)} plan +{" "}
            {hours(allowance.paidUploadSeconds)} paid +{" "}
            {hours(allowance.earnedUploadSeconds)} earned +{" "}
            {hours(allowance.grantedUploadSeconds)} granted
          </small>
        </article>
        <article>
          <span>
            <small>Live-stream allowance this month</small>
            <strong>{hours(allowance.totalLiveSeconds)} hours</strong>
          </span>
          <small>
            {hours(allowance.baseLiveSeconds)} plan +{" "}
            {hours(allowance.paidLiveSeconds)} paid +{" "}
            {hours(allowance.earnedLiveSeconds)} earned +{" "}
            {hours(allowance.grantedLiveSeconds)} granted
          </small>
        </article>
      </div>

      {canManage ? (
        <form action={action}>
          <input
            name="scopeOrganizationId"
            type="hidden"
            value={detail.organization.id}
          />
          <div className="adm-fields">
            <Field label="Credit these hours to">
              <Select
                defaultValue={`organization:${detail.organization.id}`}
                name="target"
                required
                options={[
                  {
                    value: String(`organization:${detail.organization.id}`),
                    label: ` ${detail.organization.name} \u00B7 shared organization pool `,
                  },
                  ...detail.people.map((person) => ({
                    value: String(`person:${person.id}`),
                    label: ` ${person.displayName} \u00B7 personal studio `,
                  })),
                ]}
              />
            </Field>
            <Field label="Extra upload hours">
              <Input
                defaultValue="0"
                max="10000"
                min="0"
                name="uploadHours"
                required
                step="0.25"
                type="number"
              />
            </Field>
            <Field label="Extra live hours">
              <Input
                defaultValue="0"
                max="10000"
                min="0"
                name="liveHours"
                required
                step="0.25"
                type="number"
              />
            </Field>
            <Field label="Grant duration">
              <Select
                defaultValue="current-period"
                name="cadence"
                options={[
                  {
                    value: "current-period",
                    label: ` This month \u00B7 through ${date(allowance.periodEndsAt)} `,
                  },
                  { value: "recurring", label: "Every month until revoked" },
                ]}
              />
            </Field>
            <Field label="Audit reason">
              <Textarea
                maxLength={500}
                minLength={10}
                name="reason"
                placeholder="Why this organization or player needs extra video hours"
                required
                rows={3}
              />
            </Field>
          </div>
          <Checkbox
            name="confirmed"
            required
            value="true"
            label={
              <>
                I reviewed the target, both hour amounts, and whether this
                repeats monthly.
              </>
            }
          />
          <footer>
            <ActionNotice state={state} />
            <Button disabled={pending} type="submit" variant="primary">
              {pending ? "Adding hours…" : "Add video hours"}
            </Button>
          </footer>
        </form>
      ) : (
        <p>Super Admin access is required to add or revoke video hours.</p>
      )}

      <section>
        <header>
          <div>
            <span className="td-meta">Allowance register</span>
            <h3>Granted hours</h3>
          </div>
          <Chip>{allowance.grants.length}</Chip>
        </header>
        {allowance.grants.map((grant) => (
          <AllowanceGrantRow
            canManage={canManage}
            grant={grant}
            key={grant.id}
            organizationId={detail.organization.id}
          />
        ))}
        {allowance.grants.length === 0 && (
          <p className="adm-quiet adm-empty">
            No Super Admin video-hour grants have been recorded for this
            organization.
          </p>
        )}
      </section>
    </section>
  );
}
