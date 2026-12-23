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
import type { AdminVisionOverview, VisionModelSummary } from "@duna/api";
import { useActionState } from "react";
import {
  registerVisionModelAction,
  requestVisionBenchmarkAction,
  requestVisionTrainingAction,
  reviewVisionModelAction,
  type VisionAdminActionState,
} from "./tool-actions";
import { FormNotice } from "./tool-parts";
const initialState: VisionAdminActionState = { status: "idle", message: "" };
function ActionNotice({ state }: { readonly state: VisionAdminActionState }) {
  return <FormNotice state={state} />;
}
function formatDate(value?: string): string {
  if (!value) return "Not yet";
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}
function statusTone(
  status: string,
): "positive" | "warning" | "danger" | "neutral" {
  if (["production", "passed", "succeeded"].includes(status)) return "positive";
  if (["running", "shadow", "queued", "candidate"].includes(status)) {
    return "warning";
  }
  if (["failed", "rejected"].includes(status)) return "danger";
  return "neutral";
}
function RuntimeMetrics({
  overview,
}: {
  readonly overview: AdminVisionOverview;
}) {
  const analyzed = overview.uploadedVideos.filter((video) =>
    ["ready", "needs-review"].includes(video.analysis?.status ?? ""),
  ).length;
  const completedEvals = overview.benchmarkRuns.filter(
    (run) => run.status === "passed" || run.status === "failed",
  ).length;
  const metrics = [
    {
      label: "Uploaded videos",
      value: overview.uploadedVideos.length.toLocaleString(),
      detail: "Recent footage in the analysis queue",
    },
    {
      label: "Rendered analyses",
      value: analyzed.toLocaleString(),
      detail: "Ready or waiting on human review",
    },
    {
      label: "Model evaluations",
      value: completedEvals.toLocaleString(),
      detail: "Held-out match validations completed",
    },
    {
      label: "Serving model",
      value: overview.runtime.productionModelVersion ?? "None",
      detail: overview.runtime.configured
        ? "Modal L4 is connected"
        : "Modal runtime needs configuration",
    },
  ] as const;
  return (
    <section aria-label="Vision runtime status" className="adm-grid">
      {metrics.map(({ detail, label, value }) => (
        <article key={label}>
          <span>
            <small>{label}</small>
          </span>
          <span className="td-num">{value}</span>
          <p>{detail}</p>
        </article>
      ))}
    </section>
  );
}
function ModelLabGuide({
  overview,
}: {
  readonly overview: AdminVisionOverview;
}) {
  const nextAction =
    overview.eligibility.pendingCalibrationReviews > 0
      ? {
          title: `Review ${overview.eligibility.pendingCalibrationReviews} shared ${overview.eligibility.pendingCalibrationReviews === 1 ? "example" : "examples"}`,
          detail:
            "Compare each setup preview with its court and label inaccurate lines, net placement, or framing.",
          href: "/admin/video#vision-learning",
          action: "Open review queue",
        }
      : overview.eligibility.approvedCalibrationSamples === 0
        ? {
            title: "Collect varied, consented court examples",
            detail:
              "Ask players to opt in after recording different courts, camera angles, lighting, and devices.",
            href: "/admin/video#vision-learning",
            action: "View learning queue",
          }
        : {
            title: "Inspect results from the current model",
            detail:
              "Look for repeated misses in the analyzed videos below. Training remains a separate technical handoff.",
            href: "#vision-evidence",
            action: "Review model evidence",
          };
  return (
    <section>
      <div>
        <span className="td-meta">Recommended next action</span>
        <h2>{nextAction.title}</h2>
        <p>{nextAction.detail}</p>
        <Button href={nextAction.href} variant="primary">
          {nextAction.action}
        </Button>
      </div>
      <ol>
        <li>
          <span>1</span>
          <div className="adm-row-main">
            <strong>People share examples</strong>
            <small>Consent is attached to each recording.</small>
          </div>
        </li>
        <li>
          <span>2</span>
          <div className="adm-row-main">
            <strong>You correct the evidence</strong>
            <small>Human labels prevent false court geometry.</small>
          </div>
        </li>
        <li>
          <span>3</span>
          <div className="adm-row-main">
            <strong>Technical training is prepared</strong>
            <small>An immutable dataset and budget are required.</small>
          </div>
        </li>
        <li>
          <span>4</span>
          <div className="adm-row-main">
            <strong>A candidate earns release</strong>
            <small>Held-out tests, shadow review, then two approvals.</small>
          </div>
        </li>
      </ol>
    </section>
  );
}
function UploadedVideoEvidence({
  overview,
}: {
  readonly overview: AdminVisionOverview;
}) {
  return (
    <section id="vision-evidence" className="adm-card">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Uploaded footage</span>
          <h2>What the model is seeing</h2>
          <p>
            Recent uploads and the latest analysis attached to each one. Open a
            player view to inspect the same rendered result people receive.
          </p>
        </div>
        <Chip>{overview.uploadedVideos.length}</Chip>
      </header>
      <div>
        {overview.uploadedVideos.map((video) => (
          <article key={video.id}>
            <span></span>
            <div className="adm-row-main">
              <strong>{video.title}</strong>
              <small>
                {video.ownerName} · {formatDate(video.createdAt)} ·{" "}
                {video.durationSeconds
                  ? `${Math.floor(video.durationSeconds / 60)}m ${video.durationSeconds % 60}s`
                  : "Duration processing"}
              </small>
              <span>
                <Chip tone={video.learningConsent ? "positive" : "neutral"}>
                  {video.learningConsent
                    ? "Training consent"
                    : "Private evidence"}
                </Chip>
                <Chip tone={statusTone(video.analysis?.status ?? video.status)}>
                  {video.analysis?.status ?? video.status}
                </Chip>
              </span>
            </div>
            <div>
              {video.analysis ? (
                <>
                  <strong>{video.analysis.eventCount} observed events</strong>
                  <small>
                    {video.analysis.modelVersion ??
                      video.analysis.pipelineVersion}
                    {video.analysis.calibrationQualityScore !== undefined
                      ? ` · calibration ${video.analysis.calibrationQualityScore}%`
                      : ""}
                    {video.analysis.qualityDecision
                      ? ` · ${video.analysis.qualityDecision}`
                      : ""}
                  </small>
                </>
              ) : (
                <small>Analysis has not been requested yet.</small>
              )}
            </div>
            <Button
              href={`https://duna.coach${video.playerViewPath}`}
              rel="noreferrer"
              target="_blank"
              variant="secondary"
            >
              Player view
            </Button>
          </article>
        ))}
        {overview.uploadedVideos.length === 0 && (
          <p className="adm-quiet adm-empty">
            Upload a match video to see its calibration, events, and
            player-facing output here.
          </p>
        )}
      </div>
    </section>
  );
}
function EvaluationEvidence({
  overview,
}: {
  readonly overview: AdminVisionOverview;
}) {
  return (
    <section className="adm-card">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Held-out evaluation</span>
          <h2>Does it pass real-match validation?</h2>
          <p>
            Each result is bound to an exact model and held-out match manifest;
            production still requires signed evidence and independent approval.
          </p>
        </div>
      </header>
      <div>
        {overview.benchmarkRuns.slice(0, 6).map((run) => (
          <article key={run.id}>
            <div>
              <span>
                <Chip tone={statusTone(run.status)}>{run.status}</Chip>
                <strong>{run.modelVersion}</strong>
              </span>
              <small>
                {run.benchmarkId} · {formatDate(run.updatedAt)}
              </small>
            </div>
            <div className="adm-grid">
              <span className="adm-row-main">
                <small>Contact F1</small>
                <strong>
                  {run.qualityGate?.metrics.contactF1 !== undefined
                    ? `${Math.round(run.qualityGate.metrics.contactF1 * 100)}%`
                    : "—"}
                </strong>
              </span>
              <span className="adm-row-main">
                <small>Rally F1</small>
                <strong>
                  {run.qualityGate?.metrics.rallyF1 !== undefined
                    ? `${Math.round(run.qualityGate.metrics.rallyF1 * 100)}%`
                    : "—"}
                </strong>
              </span>
              <span className="adm-row-main">
                <small>Gate</small>
                <strong>
                  {run.qualityGate?.productionEligible
                    ? "Eligible"
                    : "Not eligible"}
                </strong>
              </span>
            </div>
          </article>
        ))}
        {overview.benchmarkRuns.length === 0 && (
          <p className="adm-quiet adm-empty">
            No held-out evaluation has run yet. Candidate weights cannot serve
            production traffic.
          </p>
        )}
      </div>
    </section>
  );
}
function TrainingForm({
  overview,
}: {
  readonly overview: AdminVisionOverview;
}) {
  const [state, action, pending] = useActionState(
    requestVisionTrainingAction,
    initialState,
  );
  return (
    <section className="adm-card">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Bounded L4 job</span>
          <h2>Train a candidate</h2>
          <p>
            The dataset must include its consent ledger and immutable manifest.
            A completed run registers a candidate; it never changes traffic.
          </p>
        </div>
      </header>
      <form action={action}>
        <div className="adm-fields">
          <Field label="New model version">
            <Input
              disabled={!overview.canManage}
              name="requestedModelVersion"
              placeholder="duna-vb-2026.08.1"
              required
            />
          </Field>
          <Field label="Base model · optional">
            <Input
              disabled={!overview.canManage}
              name="baseModelVersion"
              placeholder="Current candidate or production version"
            />
          </Field>
          <Field
            label="Approved dataset ZIP in private R2"
            className="adm-wide"
          >
            <Input
              disabled={!overview.canManage}
              name="datasetR2Key"
              placeholder="vision-training/datasets/august-consented-v1.zip"
              required
            />
          </Field>
          <Field label="Code commit SHA">
            <Input
              disabled={!overview.canManage}
              name="codeCommitSha"
              pattern="[a-f0-9]{7,64}"
              required
            />
          </Field>
          <Field label="Maximum GPU budget · USD">
            <Input
              defaultValue="25"
              disabled={!overview.canManage}
              max="1000"
              min="1"
              name="budgetDollars"
              required
              step="1"
              type="number"
            />
          </Field>
          <Field label="Audit reason" className="adm-wide">
            <Input
              disabled={!overview.canManage}
              minLength={8}
              name="reason"
              placeholder="What this candidate is intended to improve"
              required
            />
          </Field>
        </div>
        <Checkbox
          disabled={!overview.canManage}
          name="confirmed"
          required
          value="true"
          label="I verified dataset rights, consent, provenance, and budget."
          description="Modal may process only the named immutable dataset for this run."
        />
        <footer className="adm-actions">
          <ActionNotice state={state} />
          <Button
            disabled={
              !overview.canManage || !overview.runtime.configured || pending
            }
            type="submit"
            variant="primary"
          >
            {" "}
            {pending ? "Starting…" : "Start L4 training"}
          </Button>
        </footer>
      </form>
    </section>
  );
}
function BenchmarkForm({
  overview,
}: {
  readonly overview: AdminVisionOverview;
}) {
  const [state, action, pending] = useActionState(
    requestVisionBenchmarkAction,
    initialState,
  );
  return (
    <section className="adm-card">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Signed match validation</span>
          <h2>Run the production gate</h2>
          <p>
            Benchmarks court geometry, event precision and recall, coverage,
            latency, and malformed-output rate against held-out match truth.
          </p>
        </div>
      </header>
      <form action={action}>
        <div className="adm-fields">
          <Field label="Exact registered model">
            <Select
              disabled={!overview.canManage}
              name="modelId"
              required
              options={[
                { value: "", label: "Choose a model" },
                ...overview.models.map((model) => ({
                  value: String(model.id),
                  label: ` ${model.version} \u00B7 ${model.status} `,
                })),
              ]}
            />
          </Field>
          <Field label="Benchmark ID">
            <Input
              disabled={!overview.canManage}
              name="benchmarkId"
              placeholder="volleyball-heldout-v1"
              required
            />
          </Field>
          <Field label="Held-out manifest in private R2" className="adm-wide">
            <Input
              disabled={!overview.canManage}
              name="datasetManifestR2Key"
              placeholder="vision-benchmarks/volleyball-heldout-v1.json"
              required
            />
          </Field>
          <Field label="Audit reason" className="adm-wide">
            <Input
              disabled={!overview.canManage}
              minLength={8}
              name="reason"
              placeholder="Why this exact bundle is ready for validation"
              required
            />
          </Field>
        </div>
        <Checkbox
          disabled={!overview.canManage}
          name="confirmed"
          required
          value="true"
          label="I verified this held-out set was not used for training."
          description="Passing results are signed and bound to the exact bundle SHA."
        />
        <footer className="adm-actions">
          <ActionNotice state={state} />
          <Button
            disabled={
              !overview.canManage ||
              !overview.runtime.configured ||
              overview.models.length === 0 ||
              pending
            }
            type="submit"
            variant="primary"
          >
            {" "}
            {pending ? "Starting…" : "Run signed benchmark"}
          </Button>
        </footer>
      </form>
    </section>
  );
}
function RegisterBundle({
  overview,
}: {
  readonly overview: AdminVisionOverview;
}) {
  const [state, action, pending] = useActionState(
    registerVisionModelAction,
    initialState,
  );
  return (
    <details className="adm-card">
      <summary>
        <span>
          <span className="td-meta">Advanced</span>
          <strong>Register an immutable model bundle</strong>
          <small>
            For externally trained, licensed weights already stored in private
            R2.
          </small>
        </span>
        <span>Open</span>
      </summary>
      <form action={action}>
        <div className="adm-fields">
          <Field label="Version">
            <Input disabled={!overview.canManage} name="version" required />
          </Field>
          <Field label="Detector family">
            <Input
              disabled={!overview.canManage}
              name="detectorFamily"
              required
            />
          </Field>
          <Field label="Source license">
            <Input
              disabled={!overview.canManage}
              name="sourceLicense"
              required
            />
          </Field>
          <Field label="Bundle SHA-256">
            <Input
              disabled={!overview.canManage}
              minLength={64}
              name="bundleSha256"
              required
            />
          </Field>
          <Field label="Private R2 prefix" className="adm-wide">
            <Input
              disabled={!overview.canManage}
              name="bundleR2Prefix"
              placeholder="vision-models/version/hash/"
              required
            />
          </Field>
          <Field label="Manifest JSON" className="adm-wide">
            <Textarea
              defaultValue="{}"
              disabled={!overview.canManage}
              name="manifest"
              required
              rows={6}
            />
          </Field>
          <Field label="Audit reason" className="adm-wide">
            <Input
              disabled={!overview.canManage}
              minLength={8}
              name="reason"
              required
            />
          </Field>
        </div>
        <Checkbox
          disabled={!overview.canManage}
          name="confirmed"
          required
          value="true"
          label="I verified license, provenance, hash, and private storage."
          description="This registers a candidate only."
        />
        <footer className="adm-actions">
          <ActionNotice state={state} />
          <Button
            disabled={!overview.canManage || pending}
            type="submit"
            variant="secondary"
          >
            {pending ? "Registering…" : "Register candidate"}
          </Button>
        </footer>
      </form>
    </details>
  );
}
function ModelReview({
  canManage,
  model,
}: {
  readonly canManage: boolean;
  readonly model: VisionModelSummary;
}) {
  const [state, action, pending] = useActionState(
    reviewVisionModelAction,
    initialState,
  );
  const productionApprovers = new Set(
    model.approvals
      .filter(
        (approval) =>
          approval.stage === "production" && approval.decision === "approved",
      )
      .map((approval) => approval.reviewerName),
  ).size;
  const productionUnlocked = Boolean(
    model.qualityGate?.productionEligible &&
    model.promotionAttestationAvailable,
  );
  return (
    <article>
      <header>
        <div>
          <span>
            <Chip tone={statusTone(model.status)}>{model.status}</Chip>
            <code>{model.bundleSha256.slice(0, 12)}</code>
          </span>
          <h3>{model.version}</h3>
          <p>
            {model.detectorFamily} · {model.sourceLicense} · registered{" "}
            {formatDate(model.createdAt)}
          </p>
        </div>
        <div aria-label={`${productionApprovers} of 2 production approvals`}>
          <span className="td-num">{productionApprovers}/2</span>
          <small>production approvals</small>
        </div>
      </header>
      <div className="adm-grid">
        <span className="adm-row-main">
          <small>Signed benchmark</small>
          <strong>
            {model.promotionAttestationAvailable ? "Verified" : "Required"}
          </strong>
        </span>
        <span className="adm-row-main">
          <small>Court error P95</small>
          <strong>
            {model.qualityGate?.metrics.courtErrorP95Pixels !== undefined
              ? `${model.qualityGate.metrics.courtErrorP95Pixels.toFixed(1)} px`
              : "Not tested"}
          </strong>
        </span>
        <span className="adm-row-main">
          <small>Contact F1</small>
          <strong>
            {model.qualityGate?.metrics.contactF1 !== undefined
              ? `${Math.round(model.qualityGate.metrics.contactF1 * 100)}%`
              : "Not tested"}
          </strong>
        </span>
        <span className="adm-row-main">
          <small>Rally F1</small>
          <strong>
            {model.qualityGate?.metrics.rallyF1 !== undefined
              ? `${Math.round(model.qualityGate.metrics.rallyF1 * 100)}%`
              : "Not tested"}
          </strong>
        </span>
      </div>
      <form action={action}>
        <input name="modelId" type="hidden" value={model.id} />
        <Field label="Stage">
          <Select
            defaultValue="shadow"
            disabled={!canManage}
            name="stage"
            options={[
              { value: "shadow", label: "Shadow traffic" },
              {
                value: "production",
                label: "Production \u00B7 two reviewers",
                disabled: !productionUnlocked,
              },
              { value: "rollback", label: "Rollback to this verified bundle" },
            ]}
          />
        </Field>
        <Field label="Decision">
          <Select
            disabled={!canManage}
            name="decision"
            options={[
              { value: "approved", label: "Approve" },
              { value: "rejected", label: "Reject" },
            ]}
          />
        </Field>
        <Field label="Review notes">
          <Input
            disabled={!canManage}
            minLength={8}
            name="notes"
            placeholder="Evidence and reasoning for this decision"
            required
          />
        </Field>
        <Checkbox
          disabled={!canManage}
          name="confirmed"
          required
          value="true"
          label="I reviewed this exact bundle SHA."
          description="Production needs a signed gate and two distinct Super Admins."
        />
        <footer>
          {!productionUnlocked && (
            <span>Production locked pending signed benchmark</span>
          )}
          <ActionNotice state={state} />
          <Button
            disabled={!canManage || pending}
            type="submit"
            variant="secondary"
          >
            {pending ? "Recording…" : "Record review"}
          </Button>
        </footer>
      </form>
      {model.approvals.length > 0 && (
        <details>
          <summary>{model.approvals.length} recorded reviews</summary>
          {model.approvals.map((approval) => (
            <p key={approval.id}>
              <strong>{approval.reviewerName}</strong> {approval.decision}{" "}
              {approval.stage} · {formatDate(approval.createdAt)}
              <span>{approval.notes}</span>
            </p>
          ))}
        </details>
      )}
    </article>
  );
}
function Runs({ overview }: { readonly overview: AdminVisionOverview }) {
  const runs = [
    ...overview.trainingRuns.map((run) => ({
      id: run.id,
      title: run.requestedModelVersion,
      type: "Training",
      status: run.status,
      detail: `${run.gpuType} · $${(run.budgetCents / 100).toFixed(0)} ceiling`,
      at: run.updatedAt,
    })),
    ...overview.benchmarkRuns.map((run) => ({
      id: run.id,
      title: run.modelVersion,
      type: "Benchmark",
      status: run.status,
      detail: run.benchmarkId,
      at: run.updatedAt,
    })),
  ]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, 12);
  return (
    <section className="adm-card">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Modal job ledger</span>
          <h2>Recent operations</h2>
        </div>
        <Chip>{runs.length}</Chip>
      </header>
      <div>
        {runs.map((run) => (
          <article key={`${run.type}:${run.id}`}>
            <span className="adm-row-main">
              <strong>{run.type}</strong>
              <small>{run.title}</small>
            </span>
            <span>
              <small>{run.detail}</small>
              <time>{formatDate(run.at)}</time>
            </span>
            <Chip tone={statusTone(run.status)}>{run.status}</Chip>
          </article>
        ))}
        {runs.length === 0 && (
          <p className="adm-quiet adm-empty">
            No training or benchmark jobs have run yet.
          </p>
        )}
      </div>
    </section>
  );
}
export function VisionModelAdmin({
  overview,
}: {
  readonly overview: AdminVisionOverview;
}) {
  return (
    <div>
      <ModelLabGuide overview={overview} />
      <RuntimeMetrics overview={overview} />
      <section>
        <div>
          <strong>Human-controlled release path</strong>
          <span>
            Upload → review rendered output → held-out match evaluation → shadow
            approval → two independent production approvals. Every step is
            immutable and audited.
          </span>
        </div>
        <Chip tone={overview.runtime.configured ? "positive" : "warning"}>
          {overview.runtime.configured
            ? "Modal L4 connected"
            : "Modal setup required"}
        </Chip>
      </section>
      <UploadedVideoEvidence overview={overview} />
      <EvaluationEvidence overview={overview} />
      <section className="adm-card">
        <header className="adm-card__head">
          <div>
            <span className="td-meta">Model decisions</span>
            <h2>Weights and approvals</h2>
            <p>
              Approve exact weights here only after you have reviewed their
              video evidence and held-out evaluation above.
            </p>
          </div>
          <Chip>{overview.models.length}</Chip>
        </header>
        <div>
          {overview.models.map((model) => (
            <ModelReview
              canManage={overview.canManage}
              key={model.id}
              model={model}
            />
          ))}
          {overview.models.length === 0 && (
            <div className="adm-quiet adm-empty">
              <strong>No model bundles registered.</strong>
              <span>
                Register the licensed bootstrap bundle or complete an L4
                training run.
              </span>
            </div>
          )}
        </div>
      </section>
      <details className="adm-card">
        <summary>
          <span>
            <span className="td-meta">Advanced operations</span>
            <strong>Train, benchmark, or register a bundle</strong>
            <small>
              Use immutable private R2 manifests only. Starting a job never
              promotes a model.
            </small>
          </span>
          <span>Open</span>
        </summary>
        <div className="adm-grid">
          <TrainingForm overview={overview} />
          <BenchmarkForm overview={overview} />
        </div>
        <div className="adm-grid">
          <Runs overview={overview} />
          <RegisterBundle overview={overview} />
        </div>
      </details>
    </div>
  );
}
