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
import type { AdminPredictionOverview } from "@duna/api";
import { useActionState } from "react";
import {
  determinePredictionMarketAction,
  recordPredictionMatchResultAction,
  settleVerifiedPredictionMarketsAction,
  setPredictionMarketTradingStatusAction,
  updatePredictionMarketRulesAction,
  type PredictionAdminActionState,
} from "./tool-actions";
import { FormNotice } from "./tool-parts";
const initialState: PredictionAdminActionState = {
  status: "idle",
  message: "",
};
const consumerOrigin =
  process.env.NEXT_PUBLIC_DUNA_WEB_URL?.replace(/\/$/, "") ??
  process.env.NEXT_PUBLIC_WEB_URL?.replace(/\/$/, "") ??
  "https://duna.coach";
function ActionNotice({
  state,
}: {
  readonly state: PredictionAdminActionState;
}) {
  return <FormNotice state={state} />;
}
function dateTimeInput(value?: string) {
  return value ? new Date(value).toISOString().slice(0, 16) : "";
}
function MarketControl({
  canManage,
  market,
}: {
  readonly canManage: boolean;
  readonly market: AdminPredictionOverview["markets"][number];
}) {
  const [rulesState, rulesAction, rulesPending] = useActionState(
    updatePredictionMarketRulesAction,
    initialState,
  );
  const [statusState, statusAction, statusPending] = useActionState(
    setPredictionMarketTradingStatusAction,
    initialState,
  );
  const [determineState, determineAction, determinePending] = useActionState(
    determinePredictionMarketAction,
    initialState,
  );
  const determined = market.status === "settled";
  return (
    <details>
      <summary>
        <span data-status={market.status}>
          {determined ? null : market.status === "open" ? null : null}
          {determined ? "Determined" : market.status}
        </span>
        <span className="adm-row-main">
          <strong>{market.title}</strong>
          <small>
            {market.yesLabel} · {market.noLabel}
          </small>
        </span>
        <span>
          <span className="td-num">
            {market.volumeCredits.toLocaleString("en-US")}
          </span>
          <small>credit volume</small>
        </span>
        <span>{market.participantCount}</span>
      </summary>

      <div>
        <section>
          <div>
            <span>
              <strong>Subject</strong>
              {market.subjectType} · {market.subjectId}
            </span>
            <span>
              <strong>Orders</strong>
              {market.openOrderCount} open
            </span>
            <span>
              <strong>Close</strong>
              {market.locksAt
                ? new Intl.DateTimeFormat("en-US", {
                    dateStyle: "medium",
                    timeStyle: "short",
                  }).format(new Date(market.locksAt))
                : "No fixed close"}
            </span>
          </div>
          <a
            href={consumerOrigin + market.marketPath}
            rel="noreferrer"
            target="_blank"
          >
            Public market
          </a>
        </section>

        <div>
          <form action={rulesAction}>
            <input name="marketId" type="hidden" value={market.id} />
            <header>
              <div>
                <span className="td-meta">
                  Rule version {market.rules.version}
                </span>
                <h3>Resolution + timing</h3>
              </div>
            </header>
            <Field label="Resolution criteria">
              <Textarea
                defaultValue={market.rules.resolutionCriteria}
                disabled={!canManage || determined}
                minLength={12}
                name="resolutionCriteria"
                required
                rows={4}
              />
            </Field>
            <Field label="Verification source">
              <Textarea
                defaultValue={market.rules.resolutionSource}
                disabled={!canManage || determined}
                minLength={5}
                name="resolutionSource"
                required
                rows={2}
              />
            </Field>
            <Field label="Close policy">
              <Textarea
                defaultValue={market.rules.closePolicy}
                disabled={!canManage || determined}
                minLength={12}
                name="closePolicy"
                required
                rows={3}
              />
            </Field>
            <div className="adm-fields">
              <Field label="Posted close">
                <input
                  defaultValue={dateTimeInput(market.locksAt)}
                  disabled={!canManage || determined}
                  name="locksAt"
                  type="datetime-local"
                />
              </Field>
              <Field label="Public note">
                <Input
                  defaultValue={String(market.rules.publicNote)}
                  disabled={!canManage || determined}
                  name="publicNote"
                />
              </Field>
            </div>
            <Field label="Change reason">
              <Input
                disabled={!canManage || determined}
                minLength={5}
                name="reason"
                placeholder="Why these market rules are changing"
                required
              />
            </Field>
            <Checkbox
              disabled={!canManage || determined}
              name="confirmed"
              required
              value="true"
              label="I reviewed the player-facing resolution language."
              description="A new immutable rule version and audit event will be created."
            />
            <footer className="adm-actions">
              <ActionNotice state={rulesState} />
              <Button
                disabled={!canManage || determined || rulesPending}
                type="submit"
                variant="primary"
              >
                {rulesPending ? "Saving…" : "Publish rule version"}
              </Button>
            </footer>
          </form>

          <aside>
            <section>
              <span className="td-meta">Trading state</span>
              <h3>
                {market.status === "open" ? "Market open" : "Orders closed"}
              </h3>
              <p>
                Locking pauses new orders. Reopening clears an elapsed close
                time; set a new one in rules before publishing.
              </p>
              {!determined && market.status !== "void" && (
                <form action={statusAction}>
                  <input name="marketId" type="hidden" value={market.id} />
                  <input
                    name="action"
                    type="hidden"
                    value={market.status === "open" ? "lock" : "reopen"}
                  />
                  <Field label="Operator reason">
                    <Input
                      disabled={!canManage}
                      minLength={5}
                      name="reason"
                      required
                    />
                  </Field>
                  <Checkbox
                    disabled={!canManage}
                    name="confirmed"
                    required
                    value="true"
                    label={
                      <>
                        {market.status === "open"
                          ? "Close new orders."
                          : "Reopen this market."}
                      </>
                    }
                    description="This state change is audit-recorded."
                  />
                  <ActionNotice state={statusState} />
                  <Button
                    disabled={!canManage || statusPending}
                    type="submit"
                    variant="secondary"
                  >
                    {statusPending
                      ? "Updating…"
                      : market.status === "open"
                        ? "Lock market"
                        : "Reopen market"}
                  </Button>
                </form>
              )}
            </section>

            {!determined && market.status !== "void" && (
              <section>
                <span className="td-meta">Final result</span>
                <h3>Mark Determined</h3>
                <p>
                  This closes every open order, returns unmatched credits, and
                  settles every matched position. It cannot be reversed here.
                </p>
                <form action={determineAction}>
                  <input name="marketId" type="hidden" value={market.id} />
                  <Field label="Verified outcome">
                    <Select
                      defaultValue=""
                      disabled={!canManage}
                      name="resolvedSide"
                      required
                      options={[
                        {
                          value: "",
                          label: "Choose final outcome",
                          disabled: true,
                        },
                        { value: "yes", label: market.yesLabel },
                        { value: "no", label: market.noLabel },
                      ]}
                    />
                  </Field>
                  <Field label="Source + reason">
                    <Textarea
                      disabled={!canManage}
                      minLength={5}
                      name="reason"
                      placeholder="Document the final verified source"
                      required
                      rows={3}
                    />
                  </Field>
                  <Checkbox
                    disabled={!canManage}
                    name="confirmed"
                    required
                    value="true"
                    label="I verified the final result."
                    description="Settle all positions and close every open order."
                  />
                  <ActionNotice state={determineState} />
                  <Button
                    disabled={!canManage || determinePending}
                    type="submit"
                    variant="primary"
                  >
                    {determinePending ? "Settling…" : "Mark Determined"}
                  </Button>
                </form>
              </section>
            )}
          </aside>
        </div>

        <section>
          <header>
            <div>
              <span className="td-meta">Public by handle</span>
              <h3>Predictors</h3>
            </div>
            <Chip>{market.predictors.length}</Chip>
          </header>
          {market.predictors.length ? (
            <div>
              {market.predictors.map((predictor, index) => (
                <span key={[predictor.handle, predictor.side, index].join(":")}>
                  <strong>@{predictor.handle}</strong>
                  {predictor.side === "yes" ? market.yesLabel : market.noLabel}
                  <small>
                    {predictor.shares.toLocaleString("en-US", {
                      maximumFractionDigits: 2,
                    })}{" "}
                    shares · {predictor.status}
                  </small>
                </span>
              ))}
            </div>
          ) : (
            <p>No matched positions.</p>
          )}
        </section>

        <details>
          <summary>
            Rule history · {market.ruleHistory.length} version
            {market.ruleHistory.length === 1 ? "" : "s"}
          </summary>
          <div>
            {market.ruleHistory.map((rule) => (
              <article key={rule.version}>
                <span>v{rule.version}</span>
                <div>
                  <strong>{rule.changeReason}</strong>
                  <p>{rule.resolutionCriteria}</p>
                  <small>
                    {new Intl.DateTimeFormat("en-US", {
                      dateStyle: "medium",
                      timeStyle: "short",
                    }).format(new Date(rule.effectiveAt))}
                    {rule.createdByHandle ? " · @" + rule.createdByHandle : ""}
                  </small>
                </div>
              </article>
            ))}
          </div>
        </details>
      </div>
    </details>
  );
}
function ManualResultControl({
  canManage,
  match,
}: {
  readonly canManage: boolean;
  readonly match: AdminPredictionOverview["manualResultMatches"][number];
}) {
  const [state, action, pending] = useActionState(
    recordPredictionMatchResultAction,
    initialState,
  );
  return (
    <details>
      <summary>
        <span>Needs final score</span>
        <span className="adm-row-main">
          <strong>{match.title}</strong>
          <small>
            {match.yesLabel} vs {match.noLabel}
            {match.playedAt
              ? ` · ${new Intl.DateTimeFormat("en-US", {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                }).format(new Date(match.playedAt))}`
              : ""}
          </small>
        </span>
        <span>
          {match.marketCount} linked market{match.marketCount === 1 ? "" : "s"}
        </span>
      </summary>
      <form action={action}>
        <input name="matchId" type="hidden" value={match.id} />
        <header>
          <div>
            <span className="td-meta">Scraper fallback</span>
            <h3>Record the verified final</h3>
            <p>
              This preserves the source-backed result, stops this match from
              appearing unresolved, and determines every linked market.
            </p>
          </div>
        </header>
        <fieldset disabled={!canManage || pending}>
          <legend>Winning team</legend>
          <label>
            <input name="winnerSide" required type="radio" value="A" />
            <span>{match.yesLabel}</span>
          </label>
          <label>
            <input name="winnerSide" required type="radio" value="B" />
            <span>{match.noLabel}</span>
          </label>
        </fieldset>
        <div role="group" aria-label="Final set scores">
          {[1, 2, 3].map((setNo) => (
            <label key={setNo}>
              <span>Set {setNo}</span>
              <Input
                aria-label={`Set ${setNo}, ${match.yesLabel}`}
                min="0"
                name={`set${setNo}A`}
                type="number"
              />
              <b>–</b>
              <Input
                aria-label={`Set ${setNo}, ${match.noLabel}`}
                min="0"
                name={`set${setNo}B`}
                type="number"
              />
            </label>
          ))}
        </div>
        <div className="adm-fields">
          <Field label="Official result link (optional)">
            <Input
              disabled={!canManage || pending}
              name="sourceUrl"
              placeholder="https://…"
              type="url"
            />
          </Field>
          <Field label="Verification note">
            <Input
              disabled={!canManage || pending}
              minLength={10}
              name="reason"
              placeholder="Official result confirmed at…"
              required
            />
          </Field>
        </div>
        <Checkbox
          disabled={!canManage || pending}
          name="confirmed"
          required
          value="true"
          label="I verified this final score and winning team."
          description="This is audit-recorded and settles all linked positions."
        />
        <footer className="adm-actions">
          <ActionNotice state={state} />
          <Button
            disabled={!canManage || pending}
            type="submit"
            variant="primary"
          >
            {pending ? "Saving final…" : "Save score + determine markets"}
          </Button>
        </footer>
      </form>
    </details>
  );
}
function VerifiedSettlementRun({ canManage }: { readonly canManage: boolean }) {
  const [state, action, pending] = useActionState(
    settleVerifiedPredictionMarketsAction,
    initialState,
  );
  return (
    <section>
      <div>
        <span className="td-meta">Verified result sweep</span>
        <h2>Determine every market with a reported final</h2>
        <p>
          Rechecks all open and closed match markets against their stored
          verified results. It never guesses a winner or touches markets still
          waiting on a result.
        </p>
      </div>
      <form action={action}>
        <Field label="Operator reason">
          <Input
            disabled={!canManage || pending}
            minLength={10}
            name="reason"
            placeholder="Verified results reviewed after source refresh"
            required
          />
        </Field>
        <Checkbox
          disabled={!canManage || pending}
          name="confirmed"
          required
          value="true"
          label="I reviewed the available final results."
          description="Every eligible market will settle immediately and be audit-recorded."
        />
        <ActionNotice state={state} />
        <Button
          disabled={!canManage || pending}
          type="submit"
          variant="secondary"
        >
          {pending ? "Checking results…" : "Determine verified markets"}
        </Button>
      </form>
    </section>
  );
}
export function PredictionAdminControls({
  overview,
}: {
  readonly overview: AdminPredictionOverview;
}) {
  const metrics = [
    ["Markets", overview.metrics.totalMarkets],
    ["Open", overview.metrics.openMarkets],
    ["Closed", overview.metrics.lockedMarkets],
    ["Determined", overview.metrics.determinedMarkets],
    ["Predictors", overview.metrics.predictorCount],
    [
      "Credit volume",
      overview.metrics.volumeCredits.toLocaleString("en-US", {
        maximumFractionDigits: 1,
      }),
    ],
  ] as const;
  return (
    <div>
      <section className="adm-grid">
        {metrics.map(([label, value]) => (
          <article key={label}>
            <span>{label}</span>
            <span className="td-num">{value}</span>
          </article>
        ))}
      </section>
      <VerifiedSettlementRun canManage={overview.canManage} />
      {overview.manualResultMatches.length > 0 && (
        <section>
          <header>
            <div>
              <span className="td-meta">Result recovery</span>
              <h2>Markets waiting on a score</h2>
              <p>
                Use a verified final when a professional scraper has not
                reported one. The score becomes the protected fallback for the
                public match result and settles linked markets together.
              </p>
            </div>
            <Chip tone="warning">
              {overview.manualResultMatches.length} waiting
            </Chip>
          </header>
          <div>
            {overview.manualResultMatches.map((match) => (
              <ManualResultControl
                canManage={overview.canManage}
                key={match.id}
                match={match}
              />
            ))}
          </div>
        </section>
      )}
      <section>
        <header>
          <div>
            <span className="td-meta">Market operations</span>
            <h2>Rules, orders + settlement</h2>
            <p>
              Inspect public participation, version player-facing rules, pause
              trading, and determine only from a verified result.
            </p>
          </div>
          <Chip tone={overview.canManage ? "positive" : "neutral"}>
            {overview.canManage ? "SuperAdmin controls" : "Read only"}
          </Chip>
        </header>
        <div>
          {overview.markets.map((market) => (
            <MarketControl
              canManage={overview.canManage}
              key={market.id}
              market={market}
            />
          ))}
          {!overview.markets.length && (
            <p className="adm-quiet adm-empty">
              No prediction markets have been created.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
