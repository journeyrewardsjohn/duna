"use client";

import {
  Button,
  Checkbox,
  Chip,
  EmptyState,
  Field,
  Input,
  Notice,
  Select,
  Textarea,
  useConfirm,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import {
  previewMatchResultAction,
  saveMatchResultAction,
  type MatchOutcome,
  type MatchPreview,
} from "./match-results-actions";
import {
  changeFromForm,
  changeSignature,
  confirmWords,
  draftFromSets,
  maxReasonLength,
  maxSets,
  minSets,
  playersText,
  ratingChangeText,
  ratingText,
  reasonProblem,
  saveInput,
  scoreLine,
  type ScoreDraft,
  type SetScore,
} from "./match-results-form";

export interface MatchRow {
  readonly matchId: string;
  readonly playedAt: string | null;
  readonly status: string;
  readonly verification: string | null;
  readonly sets: readonly SetScore[];
  readonly teamA: readonly {
    readonly personId: string;
    readonly name: string;
  }[];
  readonly teamB: readonly {
    readonly personId: string;
    readonly name: string;
  }[];
  readonly live: boolean;
  readonly correctedAt: string | null;
}

const dateText = (value: string | null) =>
  value
    ? new Intl.DateTimeFormat("en-US", { dateStyle: "medium" }).format(
        new Date(value),
      )
    : "No date";

const names = (team: MatchRow["teamA"]) =>
  team.map((player) => player.name).join(" / ") || "Unknown";

export function MatchResultsPanel({
  matches,
  query,
}: {
  readonly matches: readonly MatchRow[];
  readonly query: string;
}) {
  const [selectedId, setSelectedId] = useState<string>();
  const [outcome, setOutcome] = useState<{
    readonly value: MatchOutcome;
    readonly names: Readonly<Record<string, string>>;
  }>();
  const selected = matches.find((match) => match.matchId === selectedId);
  return (
    <div className="adm-split">
      <section className="adm-card">
        <header className="adm-card__head">
          <div>
            <span className="td-meta">Find a match</span>
            <h2>Search by player or match id</h2>
          </div>
          {query ? <Chip>{matches.length} found</Chip> : null}
        </header>
        <form action="/admin/match-results" method="get">
          <Input
            aria-label="Player name or match id"
            defaultValue={query}
            name="q"
            placeholder="Player name or match id"
            type="search"
          />
          <Button type="submit" variant="primary">
            Find matches
          </Button>
        </form>
        {query.length >= 2 && matches.length === 0 ? (
          <EmptyState
            title="No matches found"
            description="Try a different spelling, or paste the full match id."
          />
        ) : null}
        <div role="list">
          {matches.map((match) => (
            <article
              aria-current={match.matchId === selectedId ? "true" : undefined}
              key={match.matchId}
              role="listitem"
            >
              <div className="adm-card__head">
                <span className="td-meta">{dateText(match.playedAt)}</span>
                <span>
                  {match.correctedAt ? (
                    <Chip tone="warning">Corrected</Chip>
                  ) : null}
                  {match.live ? <Chip>Duna Live</Chip> : null}
                  <Chip>{match.status}</Chip>
                </span>
              </div>
              <strong>{names(match.teamA)}</strong>
              <span className="adm-figure">{scoreLine(match.sets)}</span>
              <strong>{names(match.teamB)}</strong>
              <Button
                onClick={() => {
                  setSelectedId(match.matchId);
                  setOutcome(undefined);
                }}
                variant="secondary"
              >
                {match.matchId === selectedId ? "Selected" : "Edit result"}
              </Button>
            </article>
          ))}
        </div>
      </section>
      <div>
        {outcome ? (
          <OutcomeCard names={outcome.names} outcome={outcome.value} />
        ) : null}
        {selected ? (
          <ResultEditor
            key={`${selected.matchId}:${selected.correctedAt ?? ""}`}
            match={selected}
            onSaved={setOutcome}
          />
        ) : (
          <section className="adm-card">
            <EmptyState
              title="Pick a match"
              description="Find a match and choose Edit result to change its score or void it."
            />
          </section>
        )}
      </div>
    </div>
  );
}

function ResultEditor({
  match,
  onSaved,
}: {
  readonly match: MatchRow;
  readonly onSaved: (outcome: {
    readonly value: MatchOutcome;
    readonly names: Readonly<Record<string, string>>;
  }) => void;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const [mode, setMode] = useState<"edit" | "void">("edit");
  const [draft, setDraft] = useState<ScoreDraft[]>(() =>
    draftFromSets(match.sets),
  );
  const [reason, setReason] = useState("");
  const [notify, setNotify] = useState(true);
  const [preview, setPreview] = useState<{
    readonly signature: string;
    readonly value: MatchPreview;
  }>();
  const [problem, setProblem] = useState<string>();
  const [working, startPreview] = useTransition();

  const change = useMemo(() => changeFromForm({ mode, draft }), [mode, draft]);
  const signature = changeSignature(match.matchId, change);
  const previewIsCurrent = Boolean(
    preview && signature && preview.signature === signature,
  );
  const reasonIssue = reasonProblem(reason);
  const canSave = previewIsCurrent && !reasonIssue && change !== undefined;

  const setRow = (index: number, next: Partial<ScoreDraft>) =>
    setDraft((rows) =>
      rows.map((row, at) => (at === index ? { ...row, ...next } : row)),
    );

  function runPreview() {
    if (!change || !signature) return;
    setProblem(undefined);
    startPreview(async () => {
      const result = await previewMatchResultAction({
        matchId: match.matchId,
        change,
      });
      if (result.ok) setPreview({ signature, value: result.value });
      else {
        setPreview(undefined);
        setProblem(result.message);
      }
    });
  }

  async function review() {
    if (!canSave || !preview || !change) return;
    const words = confirmWords({
      change,
      before: preview.value.before.sets,
      participantCount: preview.value.participants.length,
      notify,
    });
    const answer = await confirm.run<MatchOutcome>({
      tier: "confirm",
      destructive: true,
      ...words,
      cancelLabel: "Keep the current result",
      agentConfirm: `${words.verb}. Recalculates the Duna Rating of ${playersText(preview.value.participants.length)}.`,
      reference: `Match ${match.matchId.slice(0, 8)}`,
      errorMessage: "The result could not be saved. Nothing changed.",
      perform: async ({ idempotencyKey }) => {
        const result = await saveMatchResultAction(
          saveInput({
            matchId: match.matchId,
            change,
            reason,
            notify,
            idempotencyKey,
          }),
        );
        if (!result.ok) {
          throw Object.assign(new Error(result.message), {
            userMessage: result.message,
          });
        }
        return result.value;
      },
      success: "Result saved and the Duna Rating recalculated.",
    });
    if (answer.status === "done") {
      onSaved({
        value: answer.result,
        names: Object.fromEntries(
          preview.value.participants.map((p) => [p.personId, p.name]),
        ),
      });
      router.refresh();
    }
  }

  return (
    <section className="adm-card">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">{dateText(match.playedAt)}</span>
          <h2>
            {names(match.teamA)} vs {names(match.teamB)}
          </h2>
        </div>
        <Chip>
          <span className="adm-figure">{scoreLine(match.sets)}</span>
        </Chip>
      </header>
      {match.live ? (
        <Notice tone="warning">
          This is a Duna Live match. It is corrected through the event so its
          bracket stays consistent.
        </Notice>
      ) : null}
      <Field label="What happened">
        <Select
          aria-label="What happened"
          onValueChange={(value) => setMode(value === "void" ? "void" : "edit")}
          options={[
            { value: "edit", label: "Change the set scores" },
            { value: "void", label: "Void: this match did not happen" },
          ]}
          value={mode}
        />
      </Field>
      {mode === "edit" ? (
        <fieldset>
          <legend className="td-meta">Set scores, team A first</legend>
          {draft.map((row, index) => (
            <div className="adm-actions" key={index}>
              <Field label={`Set ${index + 1}, team A`}>
                <Input
                  className="adm-figure"
                  inputMode="numeric"
                  onChange={(event) => setRow(index, { a: event.target.value })}
                  value={row.a}
                />
              </Field>
              <Field label={`Set ${index + 1}, team B`}>
                <Input
                  className="adm-figure"
                  inputMode="numeric"
                  onChange={(event) => setRow(index, { b: event.target.value })}
                  value={row.b}
                />
              </Field>
              <Button
                disabled={draft.length <= minSets}
                onClick={() =>
                  setDraft((rows) => rows.filter((_, at) => at !== index))
                }
                variant="ghost"
              >
                Remove set {index + 1}
              </Button>
            </div>
          ))}
          <Button
            disabled={draft.length >= maxSets}
            onClick={() => setDraft((rows) => [...rows, { a: "", b: "" }])}
            variant="secondary"
          >
            Add set
          </Button>
          {!change ? (
            <p className="adm-quiet">
              Enter whole points from 0 to 99 for every set.
            </p>
          ) : null}
        </fieldset>
      ) : null}
      <Field
        error={reason && reasonIssue ? reasonIssue : undefined}
        hint="Kept in the audit log with the old and new result."
        label="Reason"
      >
        <Textarea
          maxLength={maxReasonLength}
          onChange={(event) => setReason(event.target.value)}
          placeholder="e.g. Score entered wrongly; confirmed with both captains"
          value={reason}
        />
      </Field>
      <Checkbox
        checked={notify}
        label="Notify players"
        onCheckedChange={(checked) => setNotify(checked === true)}
      />
      <div className="adm-actions">
        <Button
          disabled={!change || working}
          onClick={runPreview}
          variant="secondary"
        >
          {working ? "Working it out…" : "Preview Duna Rating effect"}
        </Button>
      </div>
      {problem ? (
        <Notice role="alert" tone="danger">
          {problem}
        </Notice>
      ) : null}
      {preview && previewIsCurrent ? (
        <PreviewTable preview={preview.value} />
      ) : preview ? (
        <Notice tone="warning">
          The inputs changed. Preview again before saving.
        </Notice>
      ) : null}
      <div className="adm-actions">
        <Button disabled={!canSave} onClick={review} variant="primary">
          {mode === "void" ? "Review and void" : "Review and save"}
        </Button>
      </div>
      {confirm.dialog}
    </section>
  );
}

function PreviewTable({ preview }: { readonly preview: MatchPreview }) {
  return (
    <div>
      <p>
        Score{" "}
        <strong className="adm-figure">{scoreLine(preview.before.sets)}</strong>{" "}
        becomes{" "}
        <strong className="adm-figure">
          {preview.after.void ? "Voided" : scoreLine(preview.after.sets)}
        </strong>
      </p>
      <table>
        <thead>
          <tr>
            <th>Player</th>
            <th>Team</th>
            <th>Duna Rating now</th>
            <th>Projected</th>
            <th>Change</th>
          </tr>
        </thead>
        <tbody>
          {preview.participants.map((player) => (
            <tr key={player.personId}>
              <td>{player.name}</td>
              <td>{player.team}</td>
              <td className="adm-figure">{ratingText(player.current)}</td>
              <td className="adm-figure">{ratingText(player.projected)}</td>
              <td className="adm-figure">
                {ratingChangeText(player.current, player.projected) ?? "–"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function OutcomeCard({
  outcome,
  names,
}: {
  readonly outcome: MatchOutcome;
  readonly names: Readonly<Record<string, string>>;
}) {
  return (
    <section className="adm-card" aria-live="polite">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Saved</span>
          <h2>
            {outcome.action === "void" ? "Match voided" : "Score changed"}
          </h2>
        </div>
        {outcome.replayed ? <Chip>Already saved</Chip> : null}
      </header>
      <p>
        <span className="adm-figure">{scoreLine(outcome.before.sets)}</span>{" "}
        became{" "}
        <span className="adm-figure">
          {outcome.after.sets ? scoreLine(outcome.after.sets) : "Voided"}
        </span>
        .{" "}
        {outcome.notified > 0
          ? `${playersText(outcome.notified)} told.`
          : "No one was told."}
      </p>
      <table>
        <thead>
          <tr>
            <th>Player</th>
            <th>Duna Rating before</th>
            <th>After</th>
            <th>Change</th>
          </tr>
        </thead>
        <tbody>
          {outcome.ratingEffect.map((row) => (
            <tr key={row.personId}>
              <td>{names[row.personId] ?? "Player"}</td>
              <td className="adm-figure">{ratingText(row.before)}</td>
              <td className="adm-figure">{ratingText(row.after)}</td>
              <td className="adm-figure">
                {ratingChangeText(row.before, row.after) ?? "–"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
