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
    <li>
      <span className="adm-row-main">
        <span>{grant.targetName}</span>
        <span className="td-meta">
          {hours(grant.uploadSeconds)} upload hours · {hours(grant.liveSeconds)}{" "}
          live hours
        </span>
        <span className="td-meta">
          {grant.cadence === "recurring"
            ? "Every month until revoked"
            : `Through ${date(grant.endsAt!)}`}{" "}
          · {grant.reason}
        </span>
      </span>
      <Chip kind="status" tone={grant.active ? "positive" : "neutral"}>
        {grant.active ? "Active" : grant.revokedAt ? "Revoked" : "Expired"}
      </Chip>
      {grant.active && canManage && (
        <form action={action} className="adm-fields adm-wide">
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
    </li>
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
    <section className="adm-card" aria-labelledby="org-video-title">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Video allowances</span>
          <h2 id="org-video-title">Upload + live-stream hours</h2>
          <p className="adm-quiet">
            Add temporary or recurring hours to the shared organization pool or
            to an individual member&apos;s personal studio.
          </p>
        </div>
        <Chip
          kind="status"
          tone={allowance.payAsYouGo ? "positive" : "neutral"}
        >
          {allowance.payAsYouGo
            ? "Pay as you go enabled"
            : "Monthly limits enforced"}
        </Chip>
      </header>

      <dl aria-label="This month's video hours" className="adm-facts">
        <div>
          <dt className="td-meta">Upload hours this month</dt>
          <dd className="adm-figure">{hours(allowance.totalUploadSeconds)}</dd>
          <dd className="td-meta">
            {hours(allowance.baseUploadSeconds)} plan +{" "}
            {hours(allowance.paidUploadSeconds)} paid +{" "}
            {hours(allowance.earnedUploadSeconds)} earned +{" "}
            {hours(allowance.grantedUploadSeconds)} granted
          </dd>
        </div>
        <div>
          <dt className="td-meta">Live hours this month</dt>
          <dd className="adm-figure">{hours(allowance.totalLiveSeconds)}</dd>
          <dd className="td-meta">
            {hours(allowance.baseLiveSeconds)} plan +{" "}
            {hours(allowance.paidLiveSeconds)} paid +{" "}
            {hours(allowance.earnedLiveSeconds)} earned +{" "}
            {hours(allowance.grantedLiveSeconds)} granted
          </dd>
        </div>
      </dl>
      <p className="adm-quiet">
        Hours come from wherever recording starts: inside{" "}
        {detail.organization.name} they use the club&apos;s shared pool; in a
        member&apos;s Personal Studio they use that person&apos;s own hours.
        Nobody is charged twice.
      </p>

      {canManage ? (
        <form action={action} className="adm-form">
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
            <Field className="adm-wide" label="Reason for the audit log">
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
          <div className="adm-actions">
            <ActionNotice state={state} />
            <Button disabled={pending} type="submit" variant="primary">
              {pending ? "Adding hours…" : "Add video hours"}
            </Button>
          </div>
        </form>
      ) : (
        <p className="adm-quiet">
          Super Admin access is required to add or revoke video hours.
        </p>
      )}

      <div className="adm-stack">
        <header className="adm-card__head">
          <h3>Extra hours granted</h3>
          <Chip kind="metric" value={allowance.grants.length}>
            grants
          </Chip>
        </header>
        {allowance.grants.length > 0 ? (
          <ul className="adm-list">
            {allowance.grants.map((grant) => (
              <AllowanceGrantRow
                canManage={canManage}
                grant={grant}
                key={grant.id}
                organizationId={detail.organization.id}
              />
            ))}
          </ul>
        ) : null}
        {allowance.grants.length === 0 && (
          <p className="adm-quiet adm-empty">
            No Super Admin video-hour grants have been recorded for this
            organization.
          </p>
        )}
      </div>
    </section>
  );
}
