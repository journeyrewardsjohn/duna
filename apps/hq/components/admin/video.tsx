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
import type {
  AdminVideoOverview,
  DunaPlusGrant,
  VisionCalibrationReviewSample,
} from "@duna/api";
import { useActionState } from "react";
import {
  grantComplimentaryDunaPlusAction,
  reviewVisionCalibrationSampleAction,
  revokeComplimentaryDunaPlusAction,
  updateVideoQuotaPolicyAction,
  type VideoAdminActionState,
} from "./tool-actions";
import { FormNotice } from "./tool-parts";
const initialState: VideoAdminActionState = {
  status: "idle",
  message: "",
};
function formatHours(seconds: number): string {
  const hours = seconds / 60 / 60;
  return hours >= 10 || Number.isInteger(hours)
    ? `${hours.toLocaleString("en-US", { maximumFractionDigits: 0 })}h`
    : `${hours.toLocaleString("en-US", { maximumFractionDigits: 1 })}h`;
}
function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 GB";
  const units = ["B", "KB", "MB", "GB", "TB"] as const;
  const exponent = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1,
  );
  return `${(bytes / 1024 ** exponent).toLocaleString("en-US", {
    maximumFractionDigits: exponent > 2 ? 1 : 0,
  })} ${units[exponent]}`;
}
function formatDate(value: string): string {
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(value));
}
function ActionNotice({ state }: { readonly state: VideoAdminActionState }) {
  return <FormNotice state={state} />;
}
function QuotaPolicy({ overview }: { readonly overview: AdminVideoOverview }) {
  const [state, action, pending] = useActionState(
    updateVideoQuotaPolicyAction,
    initialState,
  );
  return (
    <section className="adm-card">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Platform safety ceilings</span>
          <h2>Streaming + upload guardrails</h2>
          <p>
            Membership plans set each player&apos;s allowance. These ceilings
            can cap every plan during launch; person-specific overrides still
            take precedence.
          </p>
        </div>
      </header>
      <form action={action}>
        <div className="adm-fields">
          <Field label="Live stream hours">
            <Input
              defaultValue={String(overview.settings.monthlyLiveSeconds / 3600)}
              disabled={!overview.canManage}
              max="744"
              min="0"
              name="liveHours"
              required
              step="0.25"
              type="number"
            />
          </Field>
          <Field label="Uploaded video hours">
            <Input
              defaultValue={String(
                overview.settings.monthlyUploadSeconds / 3600,
              )}
              disabled={!overview.canManage}
              max="744"
              min="0"
              name="uploadHours"
              required
              step="0.25"
              type="number"
            />
          </Field>
        </div>
        <div>
          <Checkbox
            defaultChecked={overview.settings.enforceLiveLimit}
            disabled={!overview.canManage}
            name="enforceLiveLimit"
            value="true"
            label="Apply global live ceiling"
            description="Cap plan allowances at this live-broadcast maximum."
          />
          <Checkbox
            defaultChecked={overview.settings.enforceUploadLimit}
            disabled={!overview.canManage}
            name="enforceUploadLimit"
            value="true"
            label="Apply global upload ceiling"
            description="Cap plan allowances at this uploaded-video maximum."
          />
        </div>
        <Field label="Audit reason">
          <Input
            disabled={!overview.canManage}
            minLength={8}
            name="reason"
            placeholder="Why the global video policy is changing"
            required
          />
        </Field>
        <Checkbox
          disabled={!overview.canManage}
          name="confirmed"
          required
          value="true"
          label="I reviewed both allowances and enforcement states."
          description="This changes the platform ceiling for every player without a person-specific override; plan limits remain enforced."
        />
        <footer className="adm-actions">
          <ActionNotice state={state} />
          <Button
            disabled={!overview.canManage || pending}
            type="submit"
            variant="primary"
          >
            {pending ? "Saving…" : "Save video policy"}
          </Button>
        </footer>
      </form>
    </section>
  );
}
function GrantComplimentary({ canManage }: { readonly canManage: boolean }) {
  const [state, action, pending] = useActionState(
    grantComplimentaryDunaPlusAction,
    initialState,
  );
  return (
    <section className="adm-card">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Super Admin entitlement</span>
          <h2>Grant Complimentary Premium+</h2>
          <p>
            Grant by email before or after the person creates an account. Leave
            the end date empty for an indefinite entitlement.
          </p>
        </div>
      </header>
      <form action={action}>
        <div className="adm-fields">
          <Field label="Player email">
            <Input
              disabled={!canManage}
              name="email"
              placeholder="player@example.com"
              required
              type="email"
            />
          </Field>
          <Field label="End date · optional">
            <input disabled={!canManage} name="endDate" type="date" />
          </Field>
          <Field label="Audit reason" className="adm-wide">
            <Input
              disabled={!canManage}
              minLength={8}
              name="reason"
              placeholder="Why this person receives Complimentary Premium+"
              required
            />
          </Field>
        </div>
        <Checkbox
          disabled={!canManage}
          name="confirmed"
          required
          value="true"
          label="I reviewed the person, duration, and reason."
          description="This creates a local Premium+ entitlement; it does not create or alter a billing subscription."
        />
        <footer className="adm-actions">
          <ActionNotice state={state} />
          <Button
            disabled={!canManage || pending}
            type="submit"
            variant="primary"
          >
            {pending ? "Granting…" : "Grant Complimentary Premium+"}
          </Button>
        </footer>
      </form>
    </section>
  );
}
function GrantRow({
  canManage,
  grant,
}: {
  readonly canManage: boolean;
  readonly grant: DunaPlusGrant;
}) {
  const [state, action, pending] = useActionState(
    revokeComplimentaryDunaPlusAction,
    initialState,
  );
  const expired = Boolean(
    grant.endsAt && new Date(grant.endsAt).getTime() < Date.now(),
  );
  const active = grant.status === "active" && !expired;
  return (
    <article>
      <div>
        <span></span>
        <div>
          <strong>{grant.displayName ?? grant.email}</strong>
          {grant.displayName && <small>{grant.email}</small>}
          <small>
            {grant.endsAt
              ? `Through ${formatDate(grant.endsAt)}`
              : "Indefinite"}{" "}
            · {grant.reason}
          </small>
        </div>
      </div>
      <Chip tone={active ? "positive" : "neutral"}>
        {active ? "Complimentary Premium+" : expired ? "expired" : grant.status}
      </Chip>
      {active && canManage ? (
        <form action={action}>
          <input name="grantId" type="hidden" value={grant.id} />
          <Input
            aria-label={`Reason to revoke ${grant.email}`}
            minLength={8}
            name="reason"
            placeholder="Revocation reason"
            required
          />
          <Checkbox label="Confirm" name="confirmed" required value="true" />
          <Button
            aria-label={`Revoke Complimentary Premium+ for ${grant.email}`}
            disabled={pending}
            type="submit"
            variant="secondary"
          >
            {pending ? "Revoking…" : "Revoke"}
          </Button>
          <ActionNotice state={state} />
        </form>
      ) : null}
    </article>
  );
}
function EntitlementList({
  overview,
}: {
  readonly overview: AdminVideoOverview;
}) {
  return (
    <section className="adm-card">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Entitlement register</span>
          <h2>Complimentary Premium+ grants</h2>
        </div>
        <Chip>{overview.grants.length}</Chip>
      </header>
      <div>
        {overview.grants.map((grant) => (
          <GrantRow
            canManage={overview.canManage}
            grant={grant}
            key={grant.id}
          />
        ))}
        {overview.grants.length === 0 && (
          <div className="adm-quiet adm-empty">
            <strong>No complimentary grants yet.</strong>
            <span>New grants will appear here with their audit reason.</span>
          </div>
        )}
      </div>
    </section>
  );
}
function calibrationStatusTone(
  status: VisionCalibrationReviewSample["status"],
): "neutral" | "positive" | "warning" | "danger" {
  if (status === "approved" || status === "trained") return "positive";
  if (status === "rejected") return "danger";
  if (status === "pending") return "warning";
  return "neutral";
}
function CalibrationSampleRow({
  canManage,
  sample,
}: {
  readonly canManage: boolean;
  readonly sample: VisionCalibrationReviewSample;
}) {
  const [state, action, pending] = useActionState(
    reviewVisionCalibrationSampleAction,
    initialState,
  );
  const courtDetected =
    typeof sample.geometry.courtDetected === "boolean"
      ? sample.geometry.courtDetected
      : undefined;
  const netDetected =
    typeof sample.geometry.netDetected === "boolean"
      ? sample.geometry.netDetected
      : undefined;
  const orientationMatches =
    typeof sample.geometry.orientationMatches === "boolean"
      ? sample.geometry.orientationMatches
      : undefined;
  const visibleCornerCount =
    typeof sample.geometry.visibleCornerCount === "number"
      ? sample.geometry.visibleCornerCount
      : undefined;
  const signal = (value: boolean | undefined) =>
    value === true ? "Yes" : value === false ? "No" : "Check preview";
  return (
    <article>
      <div
        aria-label={
          sample.previewDataUrl
            ? `Court setup preview for ${sample.videoTitle}`
            : "Court setup preview unavailable"
        }
        className="adm-preview"
        role="img"
        style={
          sample.previewDataUrl
            ? { backgroundImage: `url(${sample.previewDataUrl})` }
            : undefined
        }
      >
        <span>{sample.qualityScore ?? "—"}/100</span>
      </div>
      <div>
        <div>
          <span className="adm-row-main">
            <strong>{sample.videoTitle}</strong>
            <small>{sample.owner.displayName}</small>
          </span>
          <Chip tone={calibrationStatusTone(sample.status)}>
            {sample.status}
          </Chip>
        </div>
        <small>
          {sample.sourceModelVersion ?? "Unversioned detector"} · queued{" "}
          {formatDate(sample.createdAt)}
        </small>
        <dl>
          <div>
            <dt>Court found</dt>
            <dd>{signal(courtDetected)}</dd>
          </div>
          <div>
            <dt>Net found</dt>
            <dd>{signal(netDetected)}</dd>
          </div>
          <div>
            <dt>Orientation</dt>
            <dd>{signal(orientationMatches)}</dd>
          </div>
          <div>
            <dt>Visible corners</dt>
            <dd>
              {visibleCornerCount === undefined
                ? "Check preview"
                : `${visibleCornerCount} of 4`}
            </dd>
          </div>
        </dl>
        {sample.reviewedAt && (
          <p>
            Reviewed {formatDate(sample.reviewedAt)}
            {sample.reviewedByName ? ` by ${sample.reviewedByName}` : ""}.{" "}
            {sample.reviewNotes}
          </p>
        )}
      </div>
      {sample.status === "pending" ? (
        <form action={action}>
          <input name="sampleId" type="hidden" value={sample.id} />
          <fieldset>
            <legend>Label what is correct</legend>
            <Field label="Court lines">
              <Select
                disabled={!canManage}
                name="courtLabel"
                required
                options={[
                  { value: "", label: "Choose" },
                  { value: "accurate", label: "Accurate" },
                  { value: "inaccurate", label: "Incorrect" },
                  { value: "unclear", label: "Cannot tell" },
                ]}
              />
            </Field>
            <Field label="Net position">
              <Select
                disabled={!canManage}
                name="netLabel"
                required
                options={[
                  { value: "", label: "Choose" },
                  { value: "accurate", label: "Accurate" },
                  { value: "inaccurate", label: "Incorrect" },
                  { value: "not-visible", label: "Not visible" },
                  { value: "unclear", label: "Cannot tell" },
                ]}
              />
            </Field>
            <Field label="Camera framing">
              <Select
                disabled={!canManage}
                name="framingLabel"
                required
                options={[
                  { value: "", label: "Choose" },
                  { value: "usable", label: "Usable" },
                  { value: "unusable", label: "Unusable" },
                  { value: "unclear", label: "Cannot tell" },
                ]}
              />
            </Field>
          </fieldset>
          <Field label="What should Vision learn from this example?">
            <Textarea
              disabled={!canManage}
              maxLength={800}
              minLength={8}
              name="notes"
              placeholder="Example: Far sideline is correct, but the left corner sits outside the frame."
              required
              rows={3}
            />
          </Field>
          <Checkbox
            disabled={!canManage}
            name="confirmed"
            required
            value="true"
            label="I reviewed the image and geometry."
          />
          <div>
            <Button
              disabled={!canManage || pending}
              name="decision"
              type="submit"
              value="rejected"
              variant="secondary"
            >
              Reject
            </Button>
            <Button
              disabled={!canManage || !sample.previewDataUrl || pending}
              name="decision"
              type="submit"
              value="approved"
              variant="primary"
            >
              Approve sample
            </Button>
          </div>
          {!sample.previewDataUrl && (
            <small>
              A preview is required before this sample can be approved. Reject
              it if the visual evidence cannot be recovered.
            </small>
          )}
          <ActionNotice state={state} />
        </form>
      ) : null}
    </article>
  );
}
function VisionLearningReview({
  overview,
}: {
  readonly overview: AdminVideoOverview;
}) {
  const learning = overview.visionLearning;
  return (
    <section id="vision-learning" className="adm-card">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Duna Vision learning lab</span>
          <h2>Consent-based calibration review</h2>
          <p>
            Players explicitly opt in. Reviewers see only the setup preview and
            court geometry; approval adds a sample to a controlled future
            training set and never starts training automatically.
          </p>
        </div>
        <div>
          <Chip tone="positive">Human review required</Chip>
        </div>
      </header>
      <div>
        <article>
          <span>1</span>
          <div>
            <strong>Compare the overlay with the court</strong>
            <p>
              Check the four court edges, net position, phone orientation, and
              whether off-screen corners point in a believable direction.
            </p>
          </div>
        </article>
        <article>
          <span>2</span>
          <div>
            <strong>Label the example precisely</strong>
            <p>
              Approve only accurate, usable geometry. Reject false courts,
              misplaced nets, or unclear framing and explain the mistake.
            </p>
          </div>
        </article>
        <article>
          <span>3</span>
          <div>
            <strong>Release improvements separately</strong>
            <p>
              Approval adds evidence to a future dataset. Training, match
              testing, shadow review, and production approval happen later.
            </p>
          </div>
        </article>
      </div>
      <div>
        <article>
          <strong>{learning.counts.pending}</strong>
          <span>Awaiting review</span>
        </article>
        <article>
          <strong>{learning.counts.approved}</strong>
          <span>Approved samples</span>
        </article>
        <article>
          <strong>{learning.counts.rejected}</strong>
          <span>Rejected samples</span>
        </article>
        <article>
          <span>{learning.insightFeedback.helpful}</span>
          <span>{learning.insightFeedback.notHelpful}</span>
          <small>Player insight feedback</small>
        </article>
      </div>
      <div>
        {learning.calibrationSamples.map((sample) => (
          <CalibrationSampleRow
            canManage={overview.canManage}
            key={sample.id}
            sample={sample}
          />
        ))}
        {learning.calibrationSamples.length === 0 && (
          <div className="adm-quiet adm-empty">
            <strong>No consented calibration samples yet.</strong>
            <span>
              New samples appear only after a player opts in and attaches a Duna
              Vision session to their recording.
            </span>
          </div>
        )}
      </div>
      <footer>
        <div>
          <strong>Finished reviewing today&apos;s shared examples?</strong>
          <span>
            The Model Lab shows what has been analyzed and whether a candidate
            is ready for controlled testing. Most reviewers should not start a
            GPU training job themselves.
          </span>
        </div>
        <Button href="/admin/vision" variant="secondary">
          Open Model Lab
        </Button>
      </footer>
    </section>
  );
}
function UsageTables({ overview }: { readonly overview: AdminVideoOverview }) {
  return (
    <div>
      <section className="adm-card">
        <header className="adm-card__head">
          <div>
            <span className="td-meta">Duna Hosting live ingest</span>
            <h2>Live now</h2>
          </div>
          <Chip tone={overview.activeStreams.length ? "live" : "neutral"}>
            {overview.activeStreams.length}
          </Chip>
        </header>
        {overview.activeStreams.map((stream) => (
          <article key={stream.id}>
            <div className="adm-row-main">
              <strong>{stream.title}</strong>
              <small>
                {stream.owner.displayName} ·{" "}
                {stream.match?.label ?? stream.event?.title ?? stream.category}
              </small>
            </div>
            <Chip tone="live">{stream.liveVisibility}</Chip>
          </article>
        ))}
        {overview.activeStreams.length === 0 && (
          <div className="adm-quiet adm-empty">
            <strong>No one is live right now.</strong>
            <span>Active live streams will appear here.</span>
          </div>
        )}
      </section>

      <section className="adm-card">
        <header className="adm-card__head">
          <div>
            <span className="td-meta">Current billing month</span>
            <h2>Highest video usage</h2>
          </div>
        </header>
        {overview.topUsage.map(({ person, usage, videoCount }) => (
          <article key={person.id}>
            <div className="adm-row-main">
              <strong>{person.displayName}</strong>
              <small>
                {videoCount} videos · {formatHours(usage.live.usedSeconds)} live
                · {formatHours(usage.uploads.usedSeconds)} uploaded
              </small>
            </div>
            <div aria-hidden>
              <i
                style={{
                  width: `${Math.min(
                    100,
                    usage.live.limitSeconds
                      ? (usage.live.usedSeconds / usage.live.limitSeconds) * 100
                      : 0,
                  )}%`,
                }}
              />
              <i
                style={{
                  width: `${Math.min(
                    100,
                    usage.uploads.limitSeconds
                      ? (usage.uploads.usedSeconds /
                          usage.uploads.limitSeconds) *
                          100
                      : 0,
                  )}%`,
                }}
              />
            </div>
          </article>
        ))}
        {overview.topUsage.length === 0 && (
          <div className="adm-quiet adm-empty">
            <strong>No monthly usage yet.</strong>
            <span>
              Player usage will appear after the first stream or upload.
            </span>
          </div>
        )}
      </section>
    </div>
  );
}
export function VideoAdminControls({
  overview,
}: {
  readonly overview: AdminVideoOverview;
}) {
  const metrics = [
    { label: "Videos", value: overview.totals.videos },
    { label: "Live now", value: overview.totals.liveNow },
    {
      label: "R2 storage",
      value: formatBytes(overview.totals.storageBytes),
    },
    {
      label: "Watched",
      value: formatHours(overview.totals.watchedSeconds),
    },
    {
      label: "Complimentary",
      value: overview.totals.complimentarySubscribers,
    },
  ] as const;
  return (
    <div className="adm-stack">
      {!overview.canManage && (
        <section className="adm-card">
          <div>
            <strong>Read-only platform access</strong>
            <p>
              Video operations are visible to administrators. Complimentary
              grants and quota policy changes require Super Admin access.
            </p>
          </div>
        </section>
      )}

      <section className="adm-grid">
        {metrics.map(({ label, value }) => (
          <article key={label} className="adm-card">
            <span>
              <small>{label}</small>
            </span>
            <span className="td-num">{value}</span>
          </article>
        ))}
      </section>

      <section className="adm-grid">
        <article className="adm-card">
          <div className="adm-row-main">
            <strong>Duna Hosting live + simulcast</strong>
            <small>
              SRT/RTMPS ingest, secure playback, replay, and YouTube
            </small>
          </div>
          <Chip tone={overview.cloudflareConfigured ? "positive" : "warning"}>
            {overview.cloudflareConfigured ? "configured" : "needs environment"}
          </Chip>
        </article>
        <article className="adm-card">
          <div className="adm-row-main">
            <strong>Duna Hosting uploads</strong>
            <small>Private multipart originals with signed playback</small>
          </div>
          <Chip tone={overview.r2Configured ? "positive" : "warning"}>
            {overview.r2Configured ? "configured" : "needs environment"}
          </Chip>
        </article>
      </section>

      <div className="adm-grid">
        <QuotaPolicy overview={overview} />
        <GrantComplimentary canManage={overview.canManage} />
      </div>
      <VisionLearningReview overview={overview} />
      <EntitlementList overview={overview} />
      <UsageTables overview={overview} />
    </div>
  );
}
