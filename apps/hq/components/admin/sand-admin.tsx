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
  PlayerMergeFieldChoice,
  PlayerMergeFieldPlan,
  PlayerMergePreview,
  SandDataOverview,
} from "@duna/api";
import type { PersonSummary } from "@duna/core";
import { useActionState, useMemo, useState } from "react";
import {
  approveSandMatchAction,
  evaluateRatingAction,
  importSandSourceAction,
  linkSandPlayerAction,
  mergeSandProfilesAction,
  previewSandProfilesAction,
  refreshFivbIndexAction,
  refreshWorldRankingsAction,
  requestProfileClaimIdCheckAction,
  reviewProfileClaimAction,
  reviewMatchHistoryDisputeAction,
  reviewSandMatchAction,
  saveAvpRosterAssignmentAction,
  saveRatingConfigurationAction,
  smokeTestScraperAction,
  updateScraperControlAction,
  type SandActionState,
} from "./sand-actions";
import { FormNotice } from "./tool-parts";
import { PlayerCombobox, type PlayerComboboxOption } from "./player-combobox";
const initialState: SandActionState = { status: "idle", message: "" };
const consumerOrigin =
  process.env.NEXT_PUBLIC_DUNA_WEB_URL?.replace(/\/$/, "") ??
  "https://duna.coach";
function liveTransportFailure(
  detail: Readonly<Record<string, unknown>> | undefined,
): string | undefined {
  const failures = detail?.failures;
  if (!Array.isArray(failures)) return undefined;
  const first = failures[0];
  if (!first || typeof first !== "object") return undefined;
  const message = Reflect.get(first, "message");
  const externalEventId = Reflect.get(first, "externalEventId");
  if (typeof message !== "string" || !message.trim()) return undefined;
  return typeof externalEventId === "string" && externalEventId
    ? `${externalEventId}: ${message}`
    : message;
}
function playerComboboxOptions(
  players: readonly PersonSummary[],
): readonly PlayerComboboxOption[] {
  return players.map((player) => ({
    id: player.id,
    displayName: player.displayName,
    handle: player.handle,
    isProfessional: player.isProfessional,
    profileClaimStatus: player.profileClaimStatus,
    rating: player.rating.display,
  }));
}
function ActionFeedback({ state }: { readonly state: SandActionState }) {
  return <FormNotice state={state} />;
}
function SourceImportForm() {
  const [state, action, pending] = useActionState(
    importSandSourceAction,
    initialState,
  );
  return (
    <form action={action}>
      <Field label="Source">
        <Select
          defaultValue="volleyball-life"
          name="source"
          options={[
            { value: "volleyball-life", label: "VolleyballLife player" },
            { value: "bvbinfo", label: "BVBInfo player" },
            { value: "fivb-12ndr", label: "FIVB event" },
            { value: "avp-league", label: "AVP League season" },
            { value: "avp-tournaments", label: "AVP tournament season" },
          ]}
        />
      </Field>
      <Field label="Player ID, event tcode, or source URL">
        <Input
          name="externalId"
          placeholder="e.g. 653, MHAM2026, or 2026"
          required
        />
      </Field>
      <Button type="submit" disabled={pending} variant="primary">
        {pending ? null : null}
        Run staged import
      </Button>
      <ActionFeedback state={state} />
    </form>
  );
}
function RefreshFivbForm() {
  const [state, action, pending] = useActionState(
    refreshFivbIndexAction,
    initialState,
  );
  return (
    <form action={action}>
      <Input
        aria-label="FIVB season"
        defaultValue={String(new Date().getFullYear())}
        name="season"
        type="number"
      />
      <Button type="submit" disabled={pending} variant="secondary">
        FIVB schedule + details
      </Button>
      <ActionFeedback state={state} />
    </form>
  );
}
function RefreshRankingsForm() {
  const [state, action, pending] = useActionState(
    refreshWorldRankingsAction,
    initialState,
  );
  return (
    <form action={action}>
      <Button type="submit" disabled={pending} variant="secondary">
        World rankings
      </Button>
      <ActionFeedback state={state} />
    </form>
  );
}
function ScraperControlCard({
  control,
  source,
}: {
  readonly control: SandDataOverview["controls"][number];
  readonly source?: SandDataOverview["sources"][number];
}) {
  const [saveState, save, saving] = useActionState(
    updateScraperControlAction,
    initialState,
  );
  const [smokeState, smoke, smoking] = useActionState(
    smokeTestScraperAction,
    initialState,
  );
  const playerCadence =
    control.source === "volleyball-life" || control.source === "bvbinfo";
  const fivbCadence = control.source === "fivb-12ndr";
  const liveTransport = control.source === "volleyball-world";
  const nativeOnly = control.source === "volleyball-life" || liveTransport;
  const transportFailure = liveTransportFailure(control.liveHealth?.detail);
  const adaptiveTransport = control.adaptiveTransport;
  const latestActivity =
    control.latestRun?.completedAt ?? control.latestRun?.startedAt;
  return (
    <article className="adm-card">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Connected source · {control.source}</span>
          <h3>{control.name}</h3>
        </div>
        <Chip tone={control.enabled ? "positive" : "warning"}>
          {control.enabled ? "accepting requests" : "paused"}
        </Chip>
      </header>
      <dl>
        <div>
          <dt>Last completed import</dt>
          <dd>
            {source?.latestImportedAt
              ? new Intl.DateTimeFormat("en-US", {
                  dateStyle: "medium",
                  timeStyle: "short",
                }).format(new Date(source.latestImportedAt))
              : "None yet"}
          </dd>
        </div>
        <div>
          <dt>Most recent check</dt>
          <dd>
            {control.latestRun
              ? `${control.latestRun.status} · ${new Intl.DateTimeFormat(
                  "en-US",
                  {
                    dateStyle: "medium",
                    timeStyle: "short",
                  },
                ).format(new Date(latestActivity!))}`
              : "No run recorded"}
          </dd>
        </div>
        <div>
          <dt>Evidence terms</dt>
          <dd>{source?.licenseStatus ?? "Not recorded"}</dd>
        </div>
      </dl>
      {liveTransport && (
        <>
          <p>
            Live transport: {control.liveHealth?.status ?? "idle"}
            {control.liveHealth?.checkedAt
              ? ` · checked ${new Intl.DateTimeFormat("en-US", {
                  timeStyle: "medium",
                }).format(new Date(control.liveHealth.checkedAt))}`
              : " · not checked yet"}
            {control.liveHealth?.latencyMs !== undefined
              ? ` · ${control.liveHealth.latencyMs} ms`
              : ""}
          </p>
          {transportFailure && <p>{transportFailure}</p>}
        </>
      )}
      {adaptiveTransport && adaptiveTransport.nativeFailureStreak > 0 && (
        <p>
          {adaptiveTransport.firecrawlPreferredUntil
            ? `Adaptive Firecrawl preference after ${adaptiveTransport.nativeFailureStreak} recovered native failures · native recovery probe after ${new Intl.DateTimeFormat(
                "en-US",
                {
                  dateStyle: "medium",
                  timeStyle: "short",
                },
              ).format(new Date(adaptiveTransport.firecrawlPreferredUntil))}`
            : `Firecrawl recovered ${adaptiveTransport.nativeFailureStreak} recent native failure${adaptiveTransport.nativeFailureStreak === 1 ? "" : "s"} · preference changes after 3`}
          {adaptiveTransport.nativeLastError
            ? ` · latest native error: ${adaptiveTransport.nativeLastError}`
            : ""}
        </p>
      )}
      <details>
        <summary>
          <span>Source settings</span>
          <small>Rate limits, refresh cadence, and retrieval method</small>
        </summary>
        <form action={save}>
          <input name="source" type="hidden" value={control.source} />
          <Checkbox
            defaultChecked={control.enabled}
            name="enabled"
            label="Permit new import requests"
            description={
              <>
                <small>Pausing keeps existing Duna evidence intact.</small>
              </>
            }
          />
          <div className="adm-stack">
            <span className="td-meta">Fetch method</span>
            {nativeOnly ? (
              <>
                <input name="engine" type="hidden" value="native" />
                <span>Official source API</span>
              </>
            ) : (
              <Select
                defaultValue={control.engine}
                name="engine"
                options={[
                  { value: "auto", label: "Automatic" },
                  { value: "native", label: "Direct HTTP" },
                  { value: "firecrawl", label: "Firecrawl" },
                ]}
              />
            )}
          </div>
          <Field label="Delay between requests (ms)">
            <Input
              defaultValue={String(control.minRequestIntervalMs)}
              min="250"
              name="minRequestIntervalMs"
              type="number"
            />
          </Field>
          <Field label="Hourly request cap">
            <Input
              defaultValue={String(control.maxRequestsPerHour)}
              min="1"
              name="maxRequestsPerHour"
              type="number"
            />
          </Field>
          {playerCadence && (
            <>
              <Field label="Refresh active linked players (hours)">
                <Input
                  defaultValue={String(
                    control.linkedPlayerActiveRefreshHours ?? "",
                  )}
                  min="1"
                  name="linkedPlayerActiveRefreshHours"
                  type="number"
                />
              </Field>
              <Field label="Refresh inactive linked players (hours)">
                <Input
                  defaultValue={String(
                    control.linkedPlayerIdleRefreshHours ?? "",
                  )}
                  min="1"
                  name="linkedPlayerIdleRefreshHours"
                  type="number"
                />
              </Field>
              <Field label="Active-player window (days)">
                <Input
                  defaultValue={String(control.activePlayerWindowDays ?? "")}
                  min="1"
                  name="activePlayerWindowDays"
                  type="number"
                />
              </Field>
            </>
          )}
          {fivbCadence && (
            <>
              <Field label="Event-detail refresh cadence (minutes)">
                <Input
                  defaultValue={String(control.activeEventRefreshMinutes ?? "")}
                  min="5"
                  name="activeEventRefreshMinutes"
                  type="number"
                />
              </Field>
              <Field label="Completed-event grace period (hours)">
                <Input
                  defaultValue={String(control.completedEventGraceHours ?? "")}
                  min="0"
                  name="completedEventGraceHours"
                  type="number"
                />
              </Field>
            </>
          )}
          {liveTransport && (
            <>
              <Checkbox
                defaultChecked={control.liveTransportEnabled}
                name="liveTransportEnabled"
                label="Enable Duna live refresh health checks"
                description={
                  <>
                    <small>
                      Monitors the official live transport without changing
                      source evidence.
                    </small>
                  </>
                }
              />
              <Field label="Official live refresh cadence (seconds)">
                <Input
                  defaultValue={String(control.liveRefreshSeconds ?? 60)}
                  min="60"
                  name="liveRefreshSeconds"
                  type="number"
                />
              </Field>
              <Field label="REST fallback cadence (seconds)">
                <Input
                  defaultValue={String(control.liveRestFallbackSeconds ?? 30)}
                  min="15"
                  name="liveRestFallbackSeconds"
                  type="number"
                />
              </Field>
            </>
          )}
          {!liveTransport && (
            <input name="liveTransportEnabled" type="hidden" value="false" />
          )}
          <Field label="Firecrawl cache lifetime (seconds)">
            <Input
              defaultValue={String(control.firecrawlCacheTtlSeconds ?? "")}
              min="0"
              name="firecrawlCacheTtlSeconds"
              type="number"
            />
          </Field>
          <Checkbox
            defaultChecked={control.firecrawlChangeTracking}
            name="firecrawlChangeTracking"
            label="Use Firecrawl change tracking"
            description={
              <>
                <small>Requests only changed pages where supported.</small>
              </>
            }
          />
          <Button type="submit" disabled={saving} variant="primary">
            {saving ? null : null}
            Save source settings
          </Button>
          <ActionFeedback state={saveState} />
        </form>
      </details>
      <form action={smoke}>
        <input name="source" type="hidden" value={control.source} />
        <Button
          type="submit"
          disabled={smoking || !control.enabled}
          variant="secondary"
        >
          {smoking ? null : null}
          Check connection
        </Button>
        <ActionFeedback state={smokeState} />
      </form>
    </article>
  );
}
function ScraperControls({
  controls,
  sources,
}: {
  readonly controls: SandDataOverview["controls"];
  readonly sources: SandDataOverview["sources"];
}) {
  return (
    <section className="adm-grid">
      {controls.map((control) => (
        <ScraperControlCard
          control={control}
          key={control.source}
          source={sources.find((source) => source.slug === control.source)}
        />
      ))}
    </section>
  );
}
function MatchReview({
  match,
}: {
  readonly match: SandDataOverview["matches"][number];
}) {
  const [approval, approve, approving] = useActionState(
    approveSandMatchAction,
    initialState,
  );
  const [review, decide, deciding] = useActionState(
    reviewSandMatchAction,
    initialState,
  );
  const side = (name: "A" | "B") =>
    match.participants
      .filter((participant) => participant.side === name)
      .map((participant) => participant.name)
      .join(" / ");
  return (
    <article>
      <header>
        <div>
          <Chip
            tone={
              match.importState === "ready"
                ? "positive"
                : match.importState === "duplicate"
                  ? "warning"
                  : "neutral"
            }
          >
            {match.importState}
          </Chip>
          <small>{match.source}</small>
        </div>
        <time>
          {match.playedAt
            ? new Intl.DateTimeFormat("en-US", {
                month: "short",
                day: "numeric",
                year: "numeric",
              }).format(new Date(match.playedAt))
            : "Scheduled"}
        </time>
      </header>
      <h3>{match.title}</h3>
      <div>
        <strong>{side("A")}</strong>
        <span>
          {match.sets.map((set) => `${set.a}–${set.b}`).join(" · ") || "TBD"}
        </span>
        <strong>{side("B")}</strong>
      </div>
      <div className="adm-actions">
        {match.importState === "ready" && (
          <form action={approve}>
            <input name="importedMatchId" type="hidden" value={match.id} />
            <Input name="reason" placeholder="Approval reason" required />
            <Button type="submit" disabled={approving} variant="secondary">
              Approve + rate
            </Button>
          </form>
        )}
        <form action={decide}>
          <input name="importedMatchId" type="hidden" value={match.id} />
          <Select
            defaultValue="excluded"
            name="decision"
            options={[
              { value: "excluded", label: "Exclude" },
              { value: "duplicate", label: "Duplicate" },
              { value: "rejected", label: "Reject" },
            ]}
          />
          <Input name="reason" placeholder="Review reason" required />
          <Button type="submit" disabled={deciding} variant="secondary">
            Save review
          </Button>
        </form>
      </div>
      <ActionFeedback state={approval} />
      <ActionFeedback state={review} />
    </article>
  );
}
function HistoryDisputeReview({
  dispute,
}: {
  readonly dispute: SandDataOverview["historyDisputes"][number];
}) {
  const [state, action, pending] = useActionState(
    reviewMatchHistoryDisputeAction,
    initialState,
  );
  return (
    <article>
      <header>
        <span>
          <Chip tone="warning">{dispute.reasonCode.replaceAll("-", " ")}</Chip>
          <small>
            Reported by {dispute.reporterName} ·{" "}
            {new Intl.DateTimeFormat("en-US", {
              dateStyle: "medium",
              timeStyle: "short",
            }).format(new Date(dispute.createdAt))}
          </small>
        </span>
        <Chip>{dispute.matchStatus}</Chip>
      </header>
      <h3>{dispute.title}</h3>
      <p>{dispute.details ?? "No additional player note was provided."}</p>
      <form action={action}>
        <input name="disputeId" type="hidden" value={dispute.id} />
        <Select
          defaultValue="upheld"
          name="decision"
          options={[
            {
              value: "upheld",
              label: "Confirm inaccurate \u00B7 keep excluded",
            },
            { value: "rejected", label: "Evidence is accurate \u00B7 restore" },
          ]}
        />
        <Input
          name="resolutionNotes"
          placeholder="Evidence reviewed and why"
          required
        />
        <Button type="submit" disabled={pending} variant="secondary">
          Resolve + rebuild ratings
        </Button>
      </form>
      <ActionFeedback state={state} />
    </article>
  );
}
export type SandDataTool = "overview" | "sources" | "reviews";
export function SandDataPanel({
  data,
  tool = "overview",
}: {
  readonly data: SandDataOverview;
  readonly tool?: SandDataTool;
}) {
  const ready = data.matches.filter((match) => match.importState === "ready");
  return (
    <div>
      <nav aria-label="Sand data operations">
        <a
          aria-current={tool === "overview" ? "page" : undefined}
          className={tool === "overview" ? "active" : undefined}
          href="/admin/sand-data?tool=overview"
        >
          Overview
        </a>
        <a
          aria-current={tool === "sources" ? "page" : undefined}
          className={tool === "sources" ? "active" : undefined}
          href="/admin/sand-data?tool=sources"
        >
          Sources + settings
        </a>
        <a
          aria-current={tool === "reviews" ? "page" : undefined}
          className={tool === "reviews" ? "active" : undefined}
          href="/admin/sand-data?tool=reviews"
        >
          Evidence reviews
        </a>
      </nav>

      {tool === "overview" && (
        <>
          <section aria-label="Sand data status" className="adm-grid">
            <article>
              <small>Ready for a decision</small>
              <span className="td-num">{ready.length}</span>
              <span>complete, mapped matches only</span>
            </article>
            <article>
              <small>Player mappings to resolve</small>
              <span className="td-num">{data.mappings.length}</span>
              <span>resolve in Player mapping</span>
            </article>
            <article>
              <small>Accuracy flags</small>
              <span className="td-num">{data.historyDisputes.length}</span>
              <span>kept out of ratings until resolved</span>
            </article>
            <article>
              <small>Source coverage</small>
              <span className="td-num">
                {data.controls.filter((control) => control.enabled).length}
              </span>
              <span>of {data.controls.length} sources accepting requests</span>
            </article>
          </section>
          <section className="adm-card">
            <header className="adm-card__head">
              <div>
                <span className="td-meta">What SuperAdmin does here</span>
                <h2>Protect the integrity of the rating record</h2>
              </div>
            </header>
            <p>
              This is an exception desk, not a manual review of every imported
              match. The system collects source evidence, checks identity,
              score, and duplicates automatically, then asks for a decision only
              when a record can affect a player’s Duna Rating.
            </p>
            <ol>
              <li>
                <span>1</span>
                <div className="adm-row-main">
                  <strong>Maintain trusted sources</strong>
                  <small>
                    Set retrieval limits and investigate a failed source check.
                  </small>
                </div>
                <a href="/admin/sand-data?tool=sources">Open sources</a>
              </li>
              <li>
                <span>2</span>
                <div className="adm-row-main">
                  <strong>Resolve identity exceptions</strong>
                  <small>
                    Map an ambiguous source player to the correct Duna profile.
                  </small>
                </div>
                <a href="/admin/player-mapping">Open mapping</a>
              </li>
              <li>
                <span>3</span>
                <div className="adm-row-main">
                  <strong>Accept or exclude credible match evidence</strong>
                  <small>
                    Accepted evidence is allowed to update Duna Rating.
                  </small>
                </div>
                <a href="/admin/sand-data?tool=reviews">Open reviews</a>
              </li>
            </ol>
          </section>
        </>
      )}

      {tool === "sources" && (
        <>
          <section className="adm-card">
            <header className="adm-card__head">
              <div>
                <span className="td-meta">Targeted source intake</span>
                <h2>Run an import</h2>
              </div>
            </header>
            <p>
              Use this for a specific player, event, or season. Imports stay
              staged until their evidence passes the automatic quality gates.
            </p>
            <SourceImportForm />
            <div>
              <RefreshFivbForm />
              <RefreshRankingsForm />
            </div>
          </section>
          <section>
            <header>
              <div>
                <span className="td-meta">Connected sources</span>
                <h2>Health, provenance, and settings</h2>
                <p>
                  Each source owns its own freshness and recent activity. Open
                  settings only when you need to adjust how it is retrieved.
                </p>
              </div>
              <Chip>{data.controls.length}</Chip>
            </header>
            <ScraperControls controls={data.controls} sources={data.sources} />
          </section>
        </>
      )}

      {tool === "reviews" && (
        <>
          <section className="adm-card">
            <header className="adm-card__head">
              <div>
                <span className="td-meta">Evidence decision desk</span>
                <h2>Review only material exceptions</h2>
              </div>
            </header>
            <p>
              Only complete, mapped matches appear here. Approving one admits
              its evidence to Duna Rating; excluding or rejecting it keeps the
              evidence without changing a player’s rating. Send incomplete
              identities to Player mapping instead.
            </p>
          </section>
          <section className="adm-card">
            <header className="adm-card__head">
              <div>
                <span className="td-meta">Rating-impacting evidence</span>
                <h2>Imported match decisions</h2>
              </div>
              <Chip tone={ready.length ? "warning" : "positive"}>
                {ready.length}
              </Chip>
            </header>
            <p>
              Only complete, mapped records can be approved. Use a review note
              so the decision remains auditable.
            </p>
            <div>
              {ready.map((match) => (
                <MatchReview key={match.id} match={match} />
              ))}
            </div>
            {ready.length === 0 && (
              <p className="adm-quiet adm-empty">
                There are no imported matches needing review.
              </p>
            )}
          </section>
          <section className="adm-card">
            <header className="adm-card__head">
              <div>
                <span className="td-meta">Player-reported evidence issue</span>
                <h2>Match accuracy reviews</h2>
              </div>
              <Chip tone={data.historyDisputes.length ? "warning" : "positive"}>
                {data.historyDisputes.length}
              </Chip>
            </header>
            <p>
              These are appeals about evidence already visible to players. A
              flagged match is held out of Duna Rating while you confirm the
              evidence or restore it with a recorded resolution.
            </p>
            <div>
              {data.historyDisputes.map((dispute) => (
                <HistoryDisputeReview dispute={dispute} key={dispute.id} />
              ))}
            </div>
            {data.historyDisputes.length === 0 && (
              <p className="adm-quiet adm-empty">
                No accuracy appeals are waiting.
              </p>
            )}
          </section>
        </>
      )}
    </div>
  );
}
function MappingReview({
  mapping,
  players,
}: {
  readonly mapping: SandDataOverview["mappings"][number];
  readonly players: readonly PersonSummary[];
}) {
  const [state, action, pending] = useActionState(
    linkSandPlayerAction,
    initialState,
  );
  const evidence =
    mapping.mappingEvidence &&
    typeof mapping.mappingEvidence === "object" &&
    !Array.isArray(mapping.mappingEvidence)
      ? mapping.mappingEvidence
      : {};
  const suggestedPersonId =
    typeof evidence.candidatePersonId === "string"
      ? evidence.candidatePersonId
      : "";
  const suggestedName =
    typeof evidence.candidateDisplayName === "string"
      ? evidence.candidateDisplayName
      : undefined;
  const suggestedHandle =
    typeof evidence.candidateHandle === "string"
      ? evidence.candidateHandle
      : "suggested-player";
  const ambiguityCount = Array.isArray(evidence.candidates)
    ? evidence.candidates.length
    : 0;
  const suggestedOption =
    suggestedPersonId && suggestedName
      ? {
          id: suggestedPersonId,
          displayName: suggestedName,
          handle: suggestedHandle,
        }
      : undefined;
  return (
    <article>
      <span>
        {mapping.displayName
          .split(/\s+/)
          .map((part) => part[0])
          .join("")
          .slice(0, 2)}
      </span>
      <div className="adm-row-main">
        <small>{mapping.source}</small>
        <strong>{mapping.displayName}</strong>
        <span>
          {mapping.isProfessional ? "Professional" : "Player"} · source ID{" "}
          {mapping.externalPersonId}
        </span>
        {mapping.sourceContext.teamName && (
          <span>
            {mapping.sourceContext.season} · {mapping.sourceContext.teamName} ·{" "}
            {mapping.sourceContext.gender}
          </span>
        )}
      </div>

      <form action={action}>
        <input name="externalProfileId" type="hidden" value={mapping.id} />
        <PlayerCombobox
          initialOptions={playerComboboxOptions(players)}
          searchHint={mapping.displayName}
          suggestedConfidence={
            suggestedOption
              ? Math.round((mapping.mappingScoreBps ?? 0) / 100)
              : undefined
          }
          suggestedOption={suggestedOption}
        />
        {suggestedName && (
          <small>
            Suggested from matching source evidence:{" "}
            <strong>{suggestedName}</strong> ·{" "}
            {((mapping.mappingScoreBps ?? 0) / 100).toFixed(0)}% confidence
          </small>
        )}
        {!suggestedName && ambiguityCount > 1 && (
          <small>
            {ambiguityCount} possible name matches found. Search to choose the
            correct player.
          </small>
        )}
        <Input
          name="reason"
          placeholder="Review note, e.g. confirmed name and source history"
          required
        />
        <Button type="submit" disabled={pending} variant="secondary">
          Confirm mapping
        </Button>
        <ActionFeedback state={state} />
      </form>
    </article>
  );
}
function AvpRosterAssignment({
  data,
  players,
}: {
  readonly data: SandDataOverview;
  readonly players: readonly PersonSummary[];
}) {
  const [state, action, pending] = useActionState(
    saveAvpRosterAssignmentAction,
    initialState,
  );
  const [selectedTeamKey, setSelectedTeamKey] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [role, setRole] = useState<"starter" | "substitute">("starter");
  const selectedTeam = data.avpTeams.find(
    (team) =>
      `${team.season}|${team.gender}|${team.teamName}` === selectedTeamKey,
  );
  const rosterListId = "avp-source-roster-names";
  if (data.avpTeams.length === 0) return null;
  return (
    <section className="adm-card">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Seasonal AVP moderation</span>
          <h2>Team roster assignments</h2>
        </div>
      </header>
      <p>
        Choose the season and source roster name, then search Duna directly.
        Existing source history is reused automatically when it identifies one
        player; ambiguous surnames remain here for review.
      </p>
      <form action={action}>
        <Field label="Season team">
          <Select
            name="team"
            onValueChange={(value) => {
              setSelectedTeamKey(value ?? "");
              setDisplayName("");
            }}
            required
            value={selectedTeamKey}
            options={[
              { value: "", label: "Choose a team" },
              ...data.avpTeams.map((team) => ({
                value: String(`${team.season}|${team.gender}|${team.teamName}`),
                label: ` ${team.season} \u00B7 ${team.teamName} \u00B7 ${team.gender} `,
              })),
            ]}
          />
        </Field>
        <Field label="Source roster name">
          <Input
            disabled={!selectedTeam}
            list={rosterListId}
            name="displayName"
            onChange={(event) => setDisplayName(event.target.value)}
            placeholder={
              selectedTeam
                ? "Choose or type the AVP roster name"
                : "Choose a season team first"
            }
            required
            value={String(displayName)}
          />
          <datalist id={rosterListId}>
            {(selectedTeam?.players ?? []).map((player) => (
              <option
                key={player.externalPersonId}
                value={player.displayName}
              />
            ))}
          </datalist>
        </Field>
        <PlayerCombobox
          initialOptions={playerComboboxOptions(players)}
          searchHint={displayName}
        />
        <Field label="Assignment">
          <Select
            name="role"
            onValueChange={(value) =>
              setRole((value ?? "") as "starter" | "substitute")
            }
            value={role}
            options={[
              { value: "starter", label: "Season roster" },
              { value: "substitute", label: "Substitute" },
            ]}
          />
        </Field>
        <Field label="Replaces">
          <Select
            disabled={role !== "substitute" || !selectedTeam}
            name="replacesExternalPersonId"
            required={role === "substitute"}
            options={[
              { value: "", label: "No replacement" },
              ...(selectedTeam?.players ?? []).map((player) => ({
                value: String(player.externalPersonId),
                label: ` ${player.displayName} `,
              })),
            ]}
          />
        </Field>
        <Field label="Starts">
          <input name="effectiveFrom" type="date" />
        </Field>
        <Field label="Ends">
          <input name="effectiveTo" type="date" />
        </Field>
        <Field label="Review note">
          <Input
            name="reason"
            placeholder="Why this season mapping is correct"
            required
          />
        </Field>
        <Button type="submit" disabled={pending} variant="primary">
          {pending ? null : null}
          Save season assignment
        </Button>
        <ActionFeedback state={state} />
      </form>
    </section>
  );
}
function LinkedMappingEditor({
  mapping,
  players,
}: {
  readonly mapping: SandDataOverview["linkedMappings"][number];
  readonly players: readonly PersonSummary[];
}) {
  const [state, action, pending] = useActionState(
    linkSandPlayerAction,
    initialState,
  );
  const currentOption = mapping.currentPlayer
    ? {
        id: mapping.currentPlayer.id,
        displayName: mapping.currentPlayer.displayName,
        handle: mapping.currentPlayer.handle,
      }
    : undefined;
  return (
    <article>
      <div className="adm-row-main">
        <small>{mapping.source}</small>
        <strong>{mapping.displayName}</strong>
        <span>
          {mapping.sourceContext.season
            ? `${mapping.sourceContext.season} · `
            : ""}
          {mapping.sourceContext.teamName
            ? `${mapping.sourceContext.teamName} · `
            : ""}
          {mapping.sourceContext.gender ??
            `source ID ${mapping.externalPersonId}`}
        </span>
      </div>

      <form action={action}>
        <input name="externalProfileId" type="hidden" value={mapping.id} />
        <PlayerCombobox
          currentOption={currentOption}
          initialOptions={playerComboboxOptions(players)}
          label="Mapped Duna player"
          searchHint={mapping.displayName}
        />
        <Input
          name="reason"
          placeholder="Reason for changing this mapping"
          required
        />
        <Button type="submit" disabled={pending} variant="secondary">
          {pending ? null : null}
          Save change
        </Button>
        <ActionFeedback state={state} />
      </form>
    </article>
  );
}
function LinkedMappingHistory({
  data,
  players,
}: {
  readonly data: SandDataOverview;
  readonly players: readonly PersonSummary[];
}) {
  const [query, setQuery] = useState("");
  const [season, setSeason] = useState("all");
  const seasons = useMemo(
    () =>
      [
        ...new Set(
          data.linkedMappings.flatMap((mapping) =>
            mapping.sourceContext.season ? [mapping.sourceContext.season] : [],
          ),
        ),
      ].sort((left, right) => right - left),
    [data.linkedMappings],
  );
  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return data.linkedMappings.filter((mapping) => {
      const matchesSeason =
        season === "all" ||
        String(mapping.sourceContext.season ?? "") === season;
      const matchesQuery =
        !normalized ||
        mapping.displayName.toLowerCase().includes(normalized) ||
        mapping.currentPlayer?.displayName.toLowerCase().includes(normalized) ||
        mapping.currentPlayer?.handle.toLowerCase().includes(normalized) ||
        mapping.source.toLowerCase().includes(normalized) ||
        mapping.sourceContext.teamName?.toLowerCase().includes(normalized);
      return matchesSeason && matchesQuery;
    });
  }, [data.linkedMappings, query, season]);
  const visible = filtered.slice(0, 40);
  return (
    <section className="adm-card">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Editable identity history</span>
          <h2>Linked player mappings</h2>
        </div>
      </header>
      <p>
        Review past source links by season and change the canonical Duna player
        at any time. Corrections update imported matches and future roster
        refreshes with an audit record.
      </p>
      <div>
        <Field label="Find a mapping">
          <Input
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Source name, Duna player, handle, or team…"
            type="search"
            value={String(query)}
          />
        </Field>
        <Field label="Season">
          <Select
            onValueChange={(value) => setSeason(value ?? "")}
            value={season}
            options={[
              { value: "all", label: "All seasons" },
              ...seasons.map((year) => ({
                value: String(year),
                label: ` ${year} `,
              })),
            ]}
          />
        </Field>
        <Chip>{filtered.length} mappings</Chip>
      </div>
      <div>
        {visible.map((mapping) => (
          <LinkedMappingEditor
            key={`${mapping.id}:${mapping.personId ?? "unlinked"}`}
            mapping={mapping}
            players={players}
          />
        ))}
      </div>
      {filtered.length === 0 && (
        <p className="adm-quiet adm-empty">
          No saved mappings match these filters.
        </p>
      )}
      {filtered.length > visible.length && (
        <small>
          Showing the 40 most recently updated matches. Narrow the search or
          season to find an older mapping.
        </small>
      )}
    </section>
  );
}
const ID_CHECK_STATUS = {
  "not-started": "Not started",
  "in-progress": "In progress",
  verified: "Verified",
  "needs-another-try": "Needs another try",
} as const;

/** The claim's Stripe ID check, stated plainly for the reviewer. */
function ClaimIdentityCheck({
  claim,
}: {
  readonly claim: SandDataOverview["profileClaimReviews"][number];
}) {
  const [state, action, pending] = useActionState(
    requestProfileClaimIdCheckAction,
    initialState,
  );
  const identity = claim.identityCheck;
  if (!identity) return null;
  const verified = identity.status === "verified";
  const headline = verified
    ? identity.match === "matched"
      ? "ID verified · details match"
      : "ID verified · details differ"
    : identity.sentWithoutVerifying
      ? "Sent without an ID check"
      : identity.required || identity.requested
        ? `ID check: ${ID_CHECK_STATUS[identity.status]}`
        : "No ID check needed";
  return (
    <div>
      <span>
        <Chip
          tone={
            verified && identity.match === "matched"
              ? "positive"
              : verified || identity.required || identity.requested
                ? "warning"
                : "neutral"
          }
        >
          {headline}
        </Chip>
        {identity.reasons.length > 0 ? (
          <small>
            {identity.reasons
              .map((reason) =>
                reason === "pro-history"
                  ? "pro-tour history"
                  : "Duna Rating 6.0 or higher",
              )
              .join(" · ")}
          </small>
        ) : null}
        {identity.requested ? <small>ID check requested</small> : null}
        {identity.record === "unverified" ? (
          <small>Unverified, may still be approved</small>
        ) : null}
      </span>
      {identity.mismatchLabels.map((label) => (
        <span key={label}>{label}</span>
      ))}
      {!verified && !identity.requested ? (
        <form action={action}>
          <input name="jobId" type="hidden" value={claim.jobId} />
          <Button disabled={pending} type="submit" variant="ghost">
            Request ID check
          </Button>
          <ActionFeedback state={state} />
        </form>
      ) : null}
    </div>
  );
}

function ProfileClaimReview({
  claim,
}: {
  readonly claim: SandDataOverview["profileClaimReviews"][number];
}) {
  const [state, action, pending] = useActionState(
    reviewProfileClaimAction,
    initialState,
  );
  const identityMatched =
    claim.identityCheck?.status === "verified" &&
    claim.identityCheck.match === "matched";
  return (
    <article>
      <header>
        <span>
          <Chip tone={claim.professionalClaim ? "warning" : "neutral"}>
            {claim.professionalClaim ? "professional claim" : "profile claim"}
          </Chip>
          <small>{claim.verificationTier}</small>
        </span>
        <time>
          {new Intl.DateTimeFormat("en-US", { dateStyle: "medium" }).format(
            new Date(claim.createdAt),
          )}
        </time>
      </header>
      <div>
        <span className="adm-row-main">
          <small>Signed-in identity</small>
          <strong>{claim.subject.displayName}</strong>
          <em>@{claim.subject.handle}</em>
        </span>

        <span className="adm-row-main">
          <small>Public profile requested</small>
          <strong>{claim.target.displayName}</strong>
          <em>@{claim.target.handle}</em>
        </span>
        {claim.additionalTargets.map((other) => (
          <span key={other.id}>
            <small>Same player, also claimed</small>
            <strong>{other.displayName}</strong>
            <em>@{other.handle}</em>
          </span>
        ))}
      </div>
      <div>
        <span>
          Exact legal name{" "}
          <Chip tone={claim.nameMatched ? "positive" : "warning"}>
            {claim.nameMatched
              ? "Matched"
              : claim.nameClose
                ? "Close, compare"
                : "Not matched"}
          </Chip>
        </span>
        {claim.birthDateMatched ? (
          <span>Birth date matched</span>
        ) : (
          <span>Partner birth date unavailable</span>
        )}
        {claim.worldRanking ? (
          <span>World #{claim.worldRanking.rank}</span>
        ) : null}
      </div>
      <div>
        {claim.officialSourceProfiles.map((source) => (
          <a
            href={source.profileUrl}
            key={`${source.sourceName}:${source.profileUrl}`}
            rel="noreferrer"
            target="_blank"
          >
            <span className="adm-row-main">
              <strong>{source.sourceName}</strong>
              <small>{source.displayName}</small>
            </span>
          </a>
        ))}
      </div>
      <ClaimIdentityCheck claim={claim} />
      {identityMatched ? (
        <form action={action}>
          <input name="jobId" type="hidden" value={claim.jobId} />
          <input name="decision" type="hidden" value="approved" />
          <input
            name="reason"
            type="hidden"
            value="The ID check verified the player's ID and selfie; the verified name and date of birth match the profile."
          />
          <Button type="submit" disabled={pending} variant="primary">
            Approve · ID verified
          </Button>
        </form>
      ) : null}
      <form action={action}>
        <input name="jobId" type="hidden" value={claim.jobId} />
        <Select
          defaultValue="approved"
          name="decision"
          options={[
            {
              value: "approved",
              label:
                claim.additionalTargets.length > 0
                  ? `Approve + consolidate all ${claim.additionalTargets.length + 1} profiles`
                  : "Approve + consolidate history",
            },
            { value: "rejected", label: "Reject + reopen profile" },
          ]}
        />
        <Checkbox
          name="officialProfileMatched"
          label="I compared the official profile page to the signed-in identity"
        />
        <Input
          name="reason"
          placeholder="Evidence reviewed and why this decision is safe"
          required
        />
        <Button type="submit" disabled={pending} variant="secondary">
          {pending ? null : null}
          Save reviewed decision
        </Button>
        <ActionFeedback state={state} />
      </form>
    </article>
  );
}
function mergeValueLabel(
  field: PlayerMergeFieldPlan,
  value: PlayerMergeFieldPlan["sourceValue"],
): string {
  if (value === null) return "No value";
  if (Array.isArray(value)) {
    const labels = value
      .map((item) => {
        const label = item.label ?? item.title ?? item.url;
        return typeof label === "string" ? label : undefined;
      })
      .filter((label): label is string => Boolean(label));
    return labels.length
      ? `${value.length} · ${labels.slice(0, 2).join(", ")}${labels.length > 2 ? "…" : ""}`
      : `${value.length} item${value.length === 1 ? "" : "s"}`;
  }
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (field.key === "heightMillimeters" && typeof value === "number") {
    return `${Math.round(value / 10)} cm`;
  }
  return String(value);
}
function MergeFieldControl({
  choice,
  field,
  onChange,
  sourceName,
  targetName,
}: {
  readonly choice: PlayerMergeFieldChoice;
  readonly field: PlayerMergeFieldPlan;
  readonly onChange: (choice: PlayerMergeFieldChoice) => void;
  readonly sourceName: string;
  readonly targetName: string;
}) {
  return (
    <article>
      <div className="adm-row-main">
        <small>{field.group}</small>
        <strong>{field.label}</strong>
      </div>
      <Select
        aria-label={`Value to keep for ${field.label}`}
        onValueChange={(value) =>
          onChange((value ?? "target") as PlayerMergeFieldChoice)
        }
        options={[
          {
            value: "target",
            label: `${targetName}: ${mergeValueLabel(field, field.targetValue)}`,
          },
          {
            value: "source",
            label: `${sourceName}: ${mergeValueLabel(field, field.sourceValue)}`,
          },
          ...(field.kind === "collection"
            ? [{ value: "combine", label: "Combine unique items" }]
            : []),
          { value: "discard", label: "Discard this field" },
        ]}
        value={choice}
      />
      <small>Duna suggests {field.suggestedChoice}</small>
    </article>
  );
}
function PlayerMergeReview({
  preview,
}: {
  readonly preview: PlayerMergePreview;
}) {
  const [state, action, pending] = useActionState(
    mergeSandProfilesAction,
    initialState,
  );
  const suggestedChoices = useMemo(
    () =>
      Object.fromEntries(
        preview.plan.fields.map((field) => [field.key, field.suggestedChoice]),
      ) as Record<string, PlayerMergeFieldChoice>,
    [preview.plan.fields],
  );
  const [choices, setChoices] = useState(suggestedChoices);
  const conflicts = preview.plan.fields.filter(
    (field) => field.status === "conflict",
  );
  const automatic = preview.plan.fields.filter((field) =>
    ["source-fill", "target-fill", "combined"].includes(field.status),
  );
  const impact = [
    ["Source profiles", preview.impact.externalProfiles],
    ["Imported matches", preview.impact.importedMatches],
    ["Team memberships", preview.impact.teamMemberships],
    ["Rating events", preview.impact.ratingEvents],
    ["Followers", preview.impact.followers],
    ["Duplicate matches", preview.impact.duplicateImportedMatches],
  ] as const;
  return (
    <div>
      <section>
        <div>
          <span></span>
          <div>
            <span className="td-meta">Duna merge intelligence</span>
            <h3>Keep {preview.plan.target.displayName} as canonical</h3>
            <p>
              Merge {preview.plan.source.displayName} into this identity with{" "}
              {preview.plan.confidence}% confidence.
            </p>
          </div>
        </div>
        <Chip tone={preview.plan.canMerge ? "positive" : "warning"}>
          {preview.plan.canMerge ? "ready to review" : "blocked"}
        </Chip>
      </section>
      <div>
        <article>
          <small>Duplicate profile</small>
          <strong>{preview.plan.source.displayName}</strong>
          <span>@{preview.plan.source.handle}</span>
          <Chip>{preview.plan.source.profileClaimStatus}</Chip>
        </article>

        <article>
          <small>Canonical survivor</small>
          <strong>{preview.plan.target.displayName}</strong>
          <span>@{preview.plan.target.handle}</span>
          <Chip tone="positive">{preview.plan.target.profileClaimStatus}</Chip>
        </article>
      </div>
      <ul>
        {preview.plan.reasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
      <div>
        {impact.map(([label, value]) => (
          <span key={label}>
            <strong>{value}</strong>
            <small>{label}</small>
          </span>
        ))}
      </div>
      {preview.plan.blockers.length > 0 ? (
        <div>
          <div>
            <strong>Merge blocked</strong>
            {preview.plan.blockers.map((blocker) => (
              <p key={blocker}>{blocker}</p>
            ))}
          </div>
        </div>
      ) : (
        <form action={action}>
          <input
            name="sourcePersonId"
            type="hidden"
            value={preview.plan.source.id}
          />
          <input
            name="targetPersonId"
            type="hidden"
            value={preview.plan.target.id}
          />
          <input
            name="fieldChoices"
            type="hidden"
            value={JSON.stringify(choices)}
          />
          <section>
            <header>
              <div>
                <span className="td-meta">Conflicts requiring a choice</span>
                <h3>
                  {conflicts.length
                    ? `${conflicts.length} field conflict${conflicts.length === 1 ? "" : "s"}`
                    : "No conflicting fields"}
                </h3>
              </div>
              <Chip tone={conflicts.length ? "warning" : "positive"}>
                {conflicts.length ? "review" : "resolved"}
              </Chip>
            </header>
            {conflicts.length ? (
              <div className="adm-fields">
                {conflicts.map((field) => (
                  <MergeFieldControl
                    choice={choices[field.key] ?? field.suggestedChoice}
                    field={field}
                    key={field.key}
                    onChange={(choice) =>
                      setChoices((current) => ({
                        ...current,
                        [field.key]: choice,
                      }))
                    }
                    sourceName={preview.plan.source.displayName}
                    targetName={preview.plan.target.displayName}
                  />
                ))}
              </div>
            ) : (
              <p className="adm-quiet adm-empty">
                Every populated field has one clear value or an identical value.
              </p>
            )}
          </section>
          {automatic.length > 0 ? (
            <details>
              <summary>
                Review {automatic.length} automatically filled or combined
                fields
              </summary>
              <div className="adm-fields">
                {automatic.map((field) => (
                  <MergeFieldControl
                    choice={choices[field.key] ?? field.suggestedChoice}
                    field={field}
                    key={field.key}
                    onChange={(choice) =>
                      setChoices((current) => ({
                        ...current,
                        [field.key]: choice,
                      }))
                    }
                    sourceName={preview.plan.source.displayName}
                    targetName={preview.plan.target.displayName}
                  />
                ))}
              </div>
            </details>
          ) : null}
          <section>
            <div>
              <strong>De-duplicate, then rescore</strong>
              <p>
                The merge will consolidate every source and match participant,
                cancel {preview.impact.duplicateCanonicalMatches} duplicate
                rated match
                {preview.impact.duplicateCanonicalMatches === 1 ? "" : "es"},
                and replay the Duna Rating projection chronologically.
              </p>
            </div>
          </section>
          <Field label="Merge reason">
            <Textarea
              minLength={10}
              name="reason"
              placeholder="Evidence reviewed and why these are the same player"
              required
              rows={3}
            />
          </Field>
          <Checkbox
            required
            label="I reviewed the canonical survivor, field conflicts, duplicate matches, and rating replay impact."
          />
          <Button disabled={pending} type="submit" variant="primary">
            {pending ? null : null}
            Merge profiles + rescore
          </Button>
          <ActionFeedback state={state} />
        </form>
      )}
    </div>
  );
}
function PlayerMergeWorkspace({
  initialPlayer,
  players,
}: {
  readonly initialPlayer?: PersonSummary;
  readonly players: readonly PersonSummary[];
}) {
  const [state, action, pending] = useActionState(
    previewSandProfilesAction,
    initialState,
  );
  const options = useMemo(() => playerComboboxOptions(players), [players]);
  const initialOption = initialPlayer
    ? options.find((option) => option.id === initialPlayer.id)
    : undefined;
  return (
    <section id="profile-merge" className="adm-card">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Map, compare, merge</span>
          <h2>Merge duplicate player profiles</h2>
        </div>
      </header>
      <p>
        Search for two profiles. Duna recommends the canonical survivor, fills
        empty fields, combines unique evidence, and asks only about real
        conflicts before any data changes.
      </p>
      <form action={action}>
        <PlayerCombobox
          currentOption={initialOption}
          initialOptions={options}
          key={`profile-a-${initialOption?.id ?? "empty"}`}
          label="Profile A"
          name="profileAId"
          placeholder="Search the first player…"
        />

        <PlayerCombobox
          initialOptions={options}
          label="Profile B"
          name="profileBId"
          placeholder="Search the possible duplicate…"
        />
        <Button disabled={pending} type="submit" variant="primary">
          {pending ? null : null}
          Preview intelligent merge
        </Button>
      </form>
      <ActionFeedback state={state} />
      {state.mergePreview ? (
        <PlayerMergeReview
          key={`${state.mergePreview.plan.source.id}-${state.mergePreview.plan.target.id}`}
          preview={state.mergePreview}
        />
      ) : null}
    </section>
  );
}
export function PlayerMappingPanel({
  data,
  players,
  query,
}: {
  readonly data: SandDataOverview;
  readonly players: readonly PersonSummary[];
  readonly query?: string;
}) {
  const [selectedPlayerId, setSelectedPlayerId] = useState<string>();
  const selectedPlayer =
    players.find((player) => player.id === selectedPlayerId) ?? players[0];
  const connectedMappings = selectedPlayer
    ? data.linkedMappings.filter(
        (mapping) => mapping.personId === selectedPlayer.id,
      )
    : [];
  const possibleIssues = selectedPlayer
    ? data.mappings.filter(
        (mapping) =>
          mapping.displayName.trim().toLowerCase() ===
          selectedPlayer.displayName.trim().toLowerCase(),
      )
    : [];
  return (
    <div>
      <section className="adm-card">
        <header className="adm-card__head">
          <div>
            <span className="td-meta">Canonical player directory</span>
            <h2>Find the right Duna identity</h2>
          </div>
          <Chip>{players.length} results</Chip>
        </header>
        <form action="/admin/player-mapping" method="get">
          <Input
            aria-label="Search Duna players"
            defaultValue={String(query)}
            name="q"
            placeholder="Search name, handle, or email…"
            type="search"
          />
          <Button type="submit" variant="primary">
            Search players
          </Button>
        </form>
        <div>
          <div>
            {players.map((player) => (
              <article
                aria-current={
                  player.id === selectedPlayer?.id ? "true" : undefined
                }
                key={player.id}
              >
                <span>
                  {player.avatarUrl ? (
                    <img alt="" src={player.avatarUrl} />
                  ) : (
                    player.initials
                  )}
                </span>
                <div className="adm-row-main">
                  <strong>{player.displayName}</strong>
                  <small>
                    @{player.handle} · {player.homeMarket}
                  </small>
                </div>
                <span className="adm-row-main">
                  <strong>{player.rating.display.toFixed(2)}</strong>
                  <small>{player.rating.confidence}</small>
                </span>
                <Chip tone={player.isProfessional ? "positive" : "neutral"}>
                  {player.isProfessional
                    ? "pro"
                    : (player.profileClaimStatus ?? "player")}
                </Chip>
                <Button
                  aria-label={`Inspect ${player.displayName}`}
                  onClick={() => setSelectedPlayerId(player.id)}
                  type="button"
                  variant="secondary"
                >
                  Inspect
                </Button>
              </article>
            ))}
            {players.length === 0 && (
              <p className="adm-quiet adm-empty">
                No Duna players match “{query}”. Try a broader name or handle.
              </p>
            )}
          </div>
          {selectedPlayer ? (
            <aside>
              <header>
                <span>
                  {selectedPlayer.avatarUrl ? (
                    <img alt="" src={selectedPlayer.avatarUrl} />
                  ) : (
                    selectedPlayer.initials
                  )}
                </span>
                <div>
                  <small>Canonical Duna identity</small>
                  <h3>{selectedPlayer.displayName}</h3>
                  <span>@{selectedPlayer.handle}</span>
                </div>
              </header>
              <dl>
                <div>
                  <dt>Duna Rating</dt>
                  <dd>{selectedPlayer.rating.display.toFixed(2)}</dd>
                </div>
                <div>
                  <dt>Claim</dt>
                  <dd>{selectedPlayer.profileClaimStatus ?? "claimed"}</dd>
                </div>
                <div>
                  <dt>Sources</dt>
                  <dd>{connectedMappings.length}</dd>
                </div>
                <div>
                  <dt>Open identity leads</dt>
                  <dd>{possibleIssues.length}</dd>
                </div>
              </dl>
              <div className="adm-actions">
                <a
                  href={`${consumerOrigin}/players/${selectedPlayer.handle}`}
                  rel="noreferrer"
                  target="_blank"
                >
                  Public profile
                </a>
                <Button
                  onClick={() =>
                    void navigator.clipboard.writeText(selectedPlayer.id)
                  }
                  type="button"
                  variant="secondary"
                >
                  Copy person ID
                </Button>
                <a href="#profile-merge">Compare + merge</a>
              </div>
              <section>
                <h4>Connected records</h4>
                {connectedMappings.map((mapping) =>
                  mapping.profileUrl ? (
                    <a
                      href={mapping.profileUrl}
                      key={mapping.id}
                      rel="noreferrer"
                      target="_blank"
                    >
                      <span className="adm-row-main">
                        <strong>{mapping.source}</strong>
                        <small>{mapping.displayName}</small>
                      </span>
                    </a>
                  ) : (
                    <span key={mapping.id}>
                      <strong>{mapping.source}</strong>
                      <small>{mapping.displayName}</small>
                    </span>
                  ),
                )}
                {connectedMappings.length === 0 ? (
                  <p>No source profile is connected yet.</p>
                ) : null}
              </section>
              {possibleIssues.length > 0 ? (
                <a href="#external-player-mapping">
                  Review {possibleIssues.length} unresolved record
                  {possibleIssues.length === 1 ? "" : "s"} with this name
                </a>
              ) : null}
            </aside>
          ) : null}
        </div>
      </section>

      <PlayerMergeWorkspace initialPlayer={selectedPlayer} players={players} />

      <section className="adm-card">
        <header className="adm-card__head">
          <div>
            <span className="td-meta">Identity ownership</span>
            <h2>Profile claims requiring review</h2>
          </div>
          <Chip tone={data.profileClaimReviews.length ? "warning" : "positive"}>
            {data.profileClaimReviews.length}
          </Chip>
        </header>
        <p>
          Professional claims require exact identity data plus a manual
          comparison against an official partner or tour profile. Approval
          consolidates match history and replays ratings when necessary.
        </p>
        <div>
          {data.profileClaimReviews.map((claim) => (
            <ProfileClaimReview claim={claim} key={claim.jobId} />
          ))}
        </div>
        {data.profileClaimReviews.length === 0 ? (
          <p className="adm-quiet adm-empty">No profile claims are waiting.</p>
        ) : null}
      </section>

      <AvpRosterAssignment data={data} players={players} />

      <div id="linked-player-mappings">
        <LinkedMappingHistory data={data} players={players} />
      </div>

      <section id="external-player-mapping" className="adm-card">
        <header className="adm-card__head">
          <div>
            <span className="td-meta">One player, one identity</span>
            <h2>External player mapping</h2>
          </div>
          <Chip tone={data.mappings.length ? "warning" : "positive"}>
            {data.mappings.length}
          </Chip>
        </header>
        <p>
          Duna now reuses exact source IDs and unique historical name matches.
          This queue holds ambiguous or new identities that still need a human
          decision.
        </p>
        <div>
          {data.mappings.map((mapping) => (
            <MappingReview
              key={mapping.id}
              mapping={mapping}
              players={players}
            />
          ))}
        </div>
        {data.mappings.length === 0 && (
          <p className="adm-quiet adm-empty">
            Every discovered player is resolved.
          </p>
        )}
      </section>
    </div>
  );
}
function RatingEvaluationForm() {
  const [state, action, pending] = useActionState(
    evaluateRatingAction,
    initialState,
  );
  return (
    <form action={action}>
      <Button type="submit" disabled={pending} variant="primary">
        Run walk-forward backtest
      </Button>
      <ActionFeedback state={state} />
    </form>
  );
}
function RatingConfigurationForm() {
  const [state, action, pending] = useActionState(
    saveRatingConfigurationAction,
    initialState,
  );
  return (
    <form action={action}>
      <Field label="Configuration name">
        <Input defaultValue="Duna Rating" name="name" required />
      </Field>
      <Field label="Parameters">
        <Textarea
          defaultValue={JSON.stringify(
            {
              weakLinkAlpha: 0.62,
              baseK: 42,
              weeklyDisplayGainCap: 0.35,
              repeatOpponentWindowDays: 30,
              sparseThreshold: 12,
              externalBlendCap: 0.45,
            },
            null,
            2,
          )}
          name="parameters"
          rows={10}
        />
      </Field>
      <Field label="Lab notes">
        <Textarea
          name="notes"
          placeholder="What changed and what the evaluation showed"
          rows={3}
        />
      </Field>
      <Field label="Review reason">
        <Input name="reason" required />
      </Field>
      <Checkbox
        name="activate"
        value="true"
        label="Activate after saving (super-admin only)"
      />
      <Button type="submit" disabled={pending} variant="primary">
        Save immutable version
      </Button>
      <ActionFeedback state={state} />
    </form>
  );
}
export function RatingsLabPanel({ data }: { readonly data: SandDataOverview }) {
  const latest = data.evaluations[0];
  const latestBacktest = data.backtests[0];
  const champion = latestBacktest?.modelSummaries.find(
    (model) => model.modelId === latestBacktest.championModelId,
  );
  return (
    <div>
      <section className="adm-grid">
        <article>
          <small>Prediction accuracy</small>
          <span className="td-num">
            {champion
              ? `${(champion.accuracy * 100).toFixed(1)}%`
              : latest
                ? `${(latest.predictionAccuracy * 100).toFixed(1)}%`
                : "—"}
          </span>
          <span>
            {latestBacktest?.matchesProcessed ?? latest?.sampleSize ?? 0}{" "}
            pre-match forecasts
          </span>
        </article>
        <article>
          <small>Brier score</small>
          <span className="td-num">
            {champion
              ? champion.brierScore.toFixed(4)
              : latest
                ? latest.brierScore.toFixed(3)
                : "—"}
          </span>
          <span>lower is better</span>
        </article>
        <article>
          <small>Configuration</small>
          <span className="td-num">
            {data.configurations.find((config) => config.active)?.version ??
              "—"}
          </span>
          <span>active version</span>
        </article>
        <article>
          <small>Players replayed</small>
          <span className="td-num">
            {latestBacktest?.playersProcessed ?? 0}
          </span>
          <span>{latestBacktest?.methodologyVersion ?? "run pending"}</span>
        </article>
        <article>
          <small>TruVolley correlation</small>
          <span className="td-num">
            {data.truVolleyBenchmark.correlation === undefined
              ? "—"
              : data.truVolleyBenchmark.correlation.toFixed(3)}
          </span>
          <span>{data.truVolleyBenchmark.sampleSize} private comparisons</span>
        </article>
        <article>
          <small>Mean rating difference</small>
          <span className="td-num">
            {data.truVolleyBenchmark.meanAbsoluteDifference === undefined
              ? "—"
              : data.truVolleyBenchmark.meanAbsoluteDifference.toFixed(2)}
          </span>
          <span>Duna Rating vs TruVolley</span>
        </article>
      </section>
      <section className="adm-card">
        <header className="adm-card__head">
          <div>
            <span className="td-meta">Private benchmark</span>
            <h2>Where Duna Rating differs</h2>
          </div>
          <Chip>super-admin only</Chip>
        </header>
        <p>
          TruVolley is an evaluation signal only. It is never shown to players
          or used as a target label for a public rating.
        </p>
        <div>
          {data.truVolleyBenchmark.players.map((player) => (
            <article key={player.personId}>
              <span className="adm-row-main">
                <strong>{player.playerName}</strong>
                <small>{player.matches ?? 0} source matches</small>
              </span>
              <span>Duna {player.dunaRating.toFixed(2)}</span>
              <span>TruVolley {player.truVolleyRating.toFixed(2)}</span>
              <Chip
                tone={
                  Math.abs(player.dunaRating - player.truVolleyRating) >= 0.75
                    ? "warning"
                    : "neutral"
                }
              >
                {(player.dunaRating - player.truVolleyRating).toFixed(2)}
              </Chip>
            </article>
          ))}
          {data.truVolleyBenchmark.players.length === 0 && (
            <p>
              No linked VolleyballLife profiles have a comparable rating yet.
            </p>
          )}
        </div>
      </section>
      <section className="adm-card">
        <header className="adm-card__head">
          <div>
            <span className="td-meta">Prediction quality</span>
            <h2>Chronological model challenge</h2>
          </div>
        </header>
        <p>
          Every probability is captured before its match is learned. Baselines,
          Elo variants, Duna ablations, and the online ensemble are scored on
          identical history without future-result leakage.
        </p>
        <RatingEvaluationForm />
        {latestBacktest ? (
          <div>
            <header>
              <span>Model</span>
              <span>Accuracy</span>
              <span>Brier</span>
              <span>Log loss</span>
              <span>AUC</span>
            </header>
            {latestBacktest.modelSummaries.map((model) => (
              <article
                data-champion={
                  model.modelId === latestBacktest.championModelId
                    ? ""
                    : undefined
                }
                key={model.modelId}
              >
                <span className="adm-row-main">
                  <strong>{model.label}</strong>
                  <small>{model.family}</small>
                </span>
                <span className="td-num">
                  {(model.accuracy * 100).toFixed(1)}%
                </span>
                <span className="td-num">{model.brierScore.toFixed(4)}</span>
                <span className="td-num">{model.logLoss.toFixed(4)}</span>
                <span className="td-num">
                  {model.areaUnderRocCurve.toFixed(3)}
                </span>
              </article>
            ))}
            <footer>
              {latestBacktest.matchesProcessed.toLocaleString()} matches ·{" "}
              {latestBacktest.playersProcessed.toLocaleString()} players ·{" "}
              {latestBacktest.dateFrom
                ? new Intl.DateTimeFormat("en-US", {
                    dateStyle: "medium",
                  }).format(new Date(latestBacktest.dateFrom))
                : "start unknown"}{" "}
              through{" "}
              {latestBacktest.dateTo
                ? new Intl.DateTimeFormat("en-US", {
                    dateStyle: "medium",
                  }).format(new Date(latestBacktest.dateTo))
                : "end unknown"}
            </footer>
          </div>
        ) : latest ? (
          <div>
            {latest.calibration.map((bucket) => (
              <div key={`${bucket.lowerBound}-${bucket.upperBound}`}>
                <span>
                  {(bucket.lowerBound * 100).toFixed(0)}–
                  {(bucket.upperBound * 100).toFixed(0)}%
                </span>
                <i
                  style={{
                    width: `${Math.max(2, bucket.observedWinRate * 100)}%`,
                  }}
                />
                <small>{bucket.predictions}</small>
              </div>
            ))}
          </div>
        ) : null}
      </section>
      <section className="adm-card">
        <header className="adm-card__head">
          <div>
            <span className="td-meta">Versioned controls</span>
            <h2>Rating configuration</h2>
          </div>
          <Chip>super-admin</Chip>
        </header>
        <RatingConfigurationForm />
      </section>
      <section className="adm-card">
        <header className="adm-card__head">
          <div>
            <span className="td-meta">Change history</span>
            <h2>Model versions</h2>
          </div>
          <Chip>{data.configurations.length}</Chip>
        </header>
        {data.configurations.map((configuration) => (
          <article key={configuration.id}>
            <span className="adm-row-main">
              <strong>
                {configuration.name} v{configuration.version}
              </strong>
              <small>{configuration.algorithmVersion}</small>
            </span>
            <Chip tone={configuration.active ? "positive" : "neutral"}>
              {configuration.active ? "active" : "archived"}
            </Chip>
          </article>
        ))}
      </section>
    </div>
  );
}
