"use client";

import {
  Button,
  CharacterCounter,
  ConfirmSlot,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  EmptyState,
  ErrorState,
  Field,
  Notice,
  NumberInput,
  RadioGroup,
  RadioOption,
  ReferenceLine,
  Skeleton,
  Textarea,
  useConfirm,
  useOnline,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  correctionPreviewAction,
  correctionsAction,
  correctResultAction,
  decidedMatchesAction,
} from "@/app/(next)/(hq)/events/live-event-actions";
import { MoneyActionError, unwrap } from "../money/money-action-result";
import {
  matchTitle,
  scoreWords,
  setsWords,
  versusWords,
  type DeskMatch,
  type DeskResultInput,
} from "./desk-model";
import { CorrectedMark } from "./desk-scoring";
import { failed, Lines } from "./event-actions";
import {
  correctionLogWords,
  correctionNotifies,
  correctionWords,
  type CorrectionChoice,
  type CorrectionEntry,
  type CorrectionPreview,
} from "./live-words";

/** What "Correct result" needs to know about a decided match. */
export interface CorrectTarget {
  readonly id: string;
  /** "Men's Open · Semi-final 1". */
  readonly title: string;
  readonly label: string;
  readonly teamA: { readonly id?: string; readonly name: string };
  readonly teamB: { readonly id?: string; readonly name: string };
  readonly sets: readonly (readonly [number, number])[];
}

export const targetOf = (match: DeskMatch): CorrectTarget => ({
  id: match.id,
  title: matchTitle(match),
  label: match.label,
  teamA: {
    ...(match.sideA.team ? { id: match.sideA.team.id } : {}),
    name: match.sideA.team?.name ?? "Team A",
  },
  teamB: {
    ...(match.sideB.team ? { id: match.sideB.team.id } : {}),
    name: match.sideB.team?.name ?? "Team B",
  },
  sets: match.score?.sets ?? [],
});

const REASON_MAXIMUM = 280;

type SetDraft = readonly [number | null, number | null];

type Step =
  | { readonly at: "score" }
  | {
      readonly at: "preview";
      readonly result: DeskResultInput;
      readonly preview: CorrectionPreview;
    };

/**
 * Correct a past result. The corrected score first; then the server's
 * preview of exactly what changes (pool standings, who advances, which
 * later matches change) and, for each later match already in play or
 * decided, the choice "Replay with the right teams" or "Let it stand";
 * then who is told and what, a reason, and one confirmation. If the
 * division moved since the preview nothing is written and the preview is
 * read again.
 */
export function CorrectResult({
  target,
  eventId,
  timeZone,
  onClose,
  onDone,
}: {
  readonly target: CorrectTarget | null;
  readonly eventId: string;
  readonly timeZone: string;
  readonly onClose: () => void;
  readonly onDone?: (words: string) => void;
}) {
  const router = useRouter();
  const inline = useConfirm({ presentation: "inline" });
  const [sets, setSets] = useState<SetDraft[]>([]);
  const [kind, setKind] = useState<"score" | "forfeit">("score");
  const [forfeitTeam, setForfeitTeam] = useState("");
  const [step, setStep] = useState<Step>({ at: "score" });
  const [choices, setChoices] = useState<readonly CorrectionChoice[]>([]);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{
    readonly message: string;
    readonly reference?: string;
  }>();
  const [note, setNote] = useState<string>();
  const id = target?.id;
  useEffect(() => {
    if (!target) return;
    setSets(
      [0, 1, 2].map((index) =>
        target.sets[index]
          ? [target.sets[index]![0], target.sets[index]![1]]
          : [null, null],
      ),
    );
    setKind("score");
    setForfeitTeam("");
    setStep({ at: "score" });
    setChoices([]);
    setReason("");
    setProblem(undefined);
    setNote(undefined);
    // A new match opened: start from its score as it stands.
  }, [id]);

  const played = sets.filter(
    ([a, b]) => a !== null && b !== null && a !== b,
  ) as [number, number][];
  const canForfeit = Boolean(target?.teamA.id && target.teamB.id);
  const result: DeskResultInput | undefined =
    kind === "forfeit"
      ? forfeitTeam
        ? { kind: "forfeit", forfeitTeamId: forfeitTeam }
        : undefined
      : played.length
        ? { kind: "score", sets: played }
        : undefined;
  const resultWords = (value: DeskResultInput) =>
    value.kind === "score"
      ? setsWords(value.sets)
      : `a forfeit by ${value.forfeitTeamId === target?.teamA.id ? target?.teamA.name : target?.teamB.name}`;

  const preview = useCallback(
    async (value: DeskResultInput, chosen: readonly CorrectionChoice[]) => {
      if (!target) return;
      setBusy(true);
      setProblem(undefined);
      try {
        const answer = await correctionPreviewAction({
          matchId: target.id,
          result: value,
          choices: chosen,
        });
        if (answer.ok) {
          // A choice the server no longer asks for is dropped.
          setStep({ at: "preview", result: value, preview: answer.data });
        } else
          setProblem({
            message: answer.message,
            ...(answer.reference ? { reference: answer.reference } : {}),
          });
      } catch {
        setProblem({
          message:
            "We couldn't reach Duna. Check your connection and try again. Nothing was changed.",
        });
      } finally {
        setBusy(false);
      }
    },
    [target],
  );

  const choose = (matchId: string, choice: "replay" | "stand") => {
    if (step.at !== "preview") return;
    const next = [
      ...choices.filter((entry) => entry.matchId !== matchId),
      { matchId, choice },
    ];
    setChoices(next);
    // Once every listed match has a choice, the server says what follows.
    if (
      step.preview.needsChoice.every((entry) =>
        next.some((made) => made.matchId === entry.match.id),
      )
    )
      void preview(step.result, next);
  };

  const done = (words: string) => {
    onClose();
    if (onDone) onDone(words);
    else router.refresh();
  };

  let body = null;
  let actions = null;
  if (target && step.at === "score") {
    body = (
      <div className="ev-form ev-correct">
        <p className="ev-quiet">
          {target.teamA.name} v {target.teamB.name}. Stands at{" "}
          <span className="ev-num">
            {setsWords(target.sets) || "no score (a forfeit)"}
          </span>
          .
        </p>
        {canForfeit ? (
          <RadioGroup
            aria-label="What the result should be"
            inline
            onValueChange={(value) =>
              setKind(value === "forfeit" ? "forfeit" : "score")
            }
            value={kind}
          >
            <RadioOption label="A score" value="score" />
            <RadioOption label="A forfeit" value="forfeit" />
          </RadioGroup>
        ) : null}
        {kind === "score" ? (
          <div className="ev-sets">
            {sets.map(([home, away], index) => (
              <div className="ev-sets__row" key={index}>
                <span className="ev-label">Set {index + 1}</span>
                <Field label={target.teamA.name}>
                  <NumberInput
                    max={99}
                    min={0}
                    onValueChange={(value) =>
                      setSets(
                        sets.map((set, at) =>
                          at === index ? [value ?? null, set[1]] : set,
                        ),
                      )
                    }
                    value={home}
                  />
                </Field>
                <Field label={target.teamB.name}>
                  <NumberInput
                    max={99}
                    min={0}
                    onValueChange={(value) =>
                      setSets(
                        sets.map((set, at) =>
                          at === index ? [set[0], value ?? null] : set,
                        ),
                      )
                    }
                    value={away}
                  />
                </Field>
              </div>
            ))}
          </div>
        ) : (
          <RadioGroup
            aria-label="Which team forfeits"
            onValueChange={(value) => setForfeitTeam(String(value))}
            value={forfeitTeam}
          >
            {[target.teamA, target.teamB].map((team) =>
              team.id ? (
                <RadioOption
                  key={team.id}
                  label={`${team.name} forfeit`}
                  value={team.id}
                />
              ) : null,
            )}
          </RadioGroup>
        )}
        <p className="ev-quiet">
          Nothing is saved yet: the next step shows exactly what this changes.
        </p>
      </div>
    );
    actions = (
      <>
        <DialogClose>Cancel</DialogClose>
        <Button
          disabled={!result || busy}
          loading={busy}
          onClick={() => result && void preview(result, [])}
          variant="primary"
        >
          See what changes
        </Button>
      </>
    );
  } else if (target && step.at === "preview") {
    const { preview: answer, result: reviewed } = step;
    const words = correctionWords(answer, timeZone);
    const reasonOk =
      reason.trim().length >= 3 && reason.length <= REASON_MAXIMUM;
    const notifies = correctionNotifies(
      answer,
      { words: resultWords(reviewed) },
      reason,
    );
    body = (
      <div className="ev-form ev-correct" aria-busy={busy || undefined}>
        {note ? (
          <Notice role="status" tone="info">
            {note}
          </Notice>
        ) : null}
        <p className="ev-desk__final">
          <span className="ev-num">{resultWords(reviewed)}</span>
          <strong>{words.headline}</strong>
          <span className="ev-quiet">{words.was}</span>
        </p>
        {words.standings.length ? (
          <section aria-label="Standings that change">
            <h3 className="ev-desk__h">Standings that change</h3>
            <ul className="ev-desk__lines">
              {words.standings.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </section>
        ) : null}
        {words.downstream.length ? (
          <section aria-label="Later matches that change">
            <h3 className="ev-desk__h">Later matches that change</h3>
            <ul className="ev-desk__lines">
              {words.downstream.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </section>
        ) : null}
        {words.choices.length ? (
          <section
            aria-label="Matches already played"
            className="ev-correct__choices"
          >
            <h3 className="ev-desk__h">
              Already played with a team that no longer belongs there
            </h3>
            <p className="ev-quiet">
              Nothing is set aside without you. Choose for each one; the preview
              then shows what follows.
            </p>
            {words.choices.map((entry) => (
              <fieldset className="ev-correct__choice" key={entry.matchId}>
                <legend>{entry.title}</legend>
                <p className="ev-quiet">{entry.words}</p>
                <RadioGroup
                  aria-label={`${entry.title}: replay or let it stand`}
                  onValueChange={(value) =>
                    choose(
                      entry.matchId,
                      value === "replay" ? "replay" : "stand",
                    )
                  }
                  value={
                    choices.find((made) => made.matchId === entry.matchId)
                      ?.choice ?? ""
                  }
                >
                  <RadioOption
                    description={entry.replay}
                    label="Replay with the right teams"
                    value="replay"
                  />
                  <RadioOption
                    description={entry.stand}
                    label="Let it stand"
                    value="stand"
                  />
                </RadioGroup>
              </fieldset>
            ))}
          </section>
        ) : null}
        {words.notes.map((line) => (
          <p className="ev-quiet" key={line}>
            {line}
          </p>
        ))}
        {answer.canApply ? (
          <>
            <section aria-label="Who is told">
              <h3 className="ev-desk__h">Who is told, and what</h3>
              <ul className="ev-desk__lines">
                {notifies.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </section>
            <Field
              hint="The two teams read this. It is never public. Plain text."
              label="Reason"
            >
              <Textarea
                maxLength={REASON_MAXIMUM}
                onChange={(event) => setReason(event.target.value)}
                rows={2}
                value={reason}
              />
            </Field>
            <CharacterCounter max={REASON_MAXIMUM} value={reason} />
          </>
        ) : null}
      </div>
    );
    actions = (
      <>
        <Button
          onClick={() => {
            setStep({ at: "score" });
            setChoices([]);
            setProblem(undefined);
            setNote(undefined);
          }}
          variant="ghost"
        >
          Change the score
        </Button>
        {choices.length > 0 && answer.needsChoice.length === 0 ? (
          <Button
            onClick={() => {
              setChoices([]);
              void preview(reviewed, []);
            }}
            variant="ghost"
          >
            Choose again
          </Button>
        ) : null}
        {answer.canApply ? (
          <Button
            disabled={!reasonOk || busy}
            onClick={() =>
              void inline
                .run({
                  tier: "confirm",
                  title: `Correct ${target.label} to ${resultWords(reviewed)}?`,
                  description: (
                    <>
                      {words.headline} {words.was}
                      <Lines
                        items={[...words.standings, ...words.downstream]}
                      />
                    </>
                  ),
                  affected: notifies.slice(0, 3).join(" "),
                  verb: "Correct result",
                  cancelLabel: "Go back",
                  agentConfirm: `Corrects ${target.label} to ${resultWords(reviewed)}`,
                  perform: async ({ idempotencyKey }) => {
                    const saved = await correctResultAction({
                      sessionId: eventId,
                      matchId: target.id,
                      result: reviewed,
                      choices: answer.downstream.flatMap((change) =>
                        change.choice
                          ? [
                              {
                                matchId: change.match.id,
                                choice: change.choice,
                              },
                            ]
                          : [],
                      ),
                      previewHash: answer.previewHash,
                      reason,
                      idempotencyKey,
                    });
                    if (
                      !saved.ok &&
                      /changed since you reviewed/.test(saved.message)
                    ) {
                      // Refused because the division moved: read it again.
                      setNote(
                        "The division changed while you were reading this. This is what the correction changes now.",
                      );
                      setChoices([]);
                      void preview(reviewed, []);
                      throw new MoneyActionError(
                        "The division changed since you reviewed this correction, so nothing was changed. Review it again.",
                        saved.code,
                        saved.reference,
                      );
                    }
                    return unwrap(saved);
                  },
                  success: "Result corrected",
                  report: failed("hq.events.correct_result_failed"),
                })
                .then((outcome) => {
                  if (outcome.status !== "done") return;
                  const { notices, replays } = outcome.result;
                  done(
                    [
                      `${target.label} is corrected to ${resultWords(reviewed)}.`,
                      replays.length
                        ? `${replays.length} ${replays.length === 1 ? "match goes" : "matches go"} back in the queue to be played again.`
                        : "",
                      `${notices.sent} ${notices.sent === 1 ? "notice" : "notices"} sent.`,
                      notices.notConfigured
                        ? `${notices.notConfigured} recorded only: phone notifications aren't available for your club yet.`
                        : "",
                    ]
                      .filter(Boolean)
                      .join(" "),
                  );
                })
            }
            variant="primary"
          >
            Review and correct
          </Button>
        ) : (
          <Button disabled variant="primary">
            {answer.needsChoice.length
              ? "Choose for each match first"
              : "This can't be corrected now"}
          </Button>
        )}
      </>
    );
  }

  return (
    <Dialog
      {...inline.hostProps}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      open={target !== null}
    >
      {target ? (
        <DialogContent description={target.title} title="Correct result">
          <ConfirmSlot confirm={inline}>
            {body}
            {problem ? (
              <Notice
                role="alert"
                title="This couldn't be checked"
                tone="attention"
              >
                {problem.message}
                {problem.reference ? (
                  <ReferenceLine reference={problem.reference} />
                ) : null}
              </Notice>
            ) : null}
            <DialogActions>{actions}</DialogActions>
          </ConfirmSlot>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

/** The corrections log: staff only, with the reasons. */
export function CorrectionsLog({
  entries,
  timeZone,
}: {
  readonly entries: readonly CorrectionEntry[];
  readonly timeZone: string;
}) {
  if (entries.length === 0)
    return (
      <p className="ev-quiet">
        No result has been corrected. A correction shows here with its reason,
        who made it and what it changed.
      </p>
    );
  return (
    <ol aria-label="Corrections, newest first" className="ev-correct__log">
      {entries.map((entry) => {
        const words = correctionLogWords(entry, timeZone);
        return (
          <li key={entry.id}>
            <strong>{words.title}</strong>
            <span className="ev-num">{words.change}</span>
            <span>Reason: {entry.reason}</span>
            <span className="ev-quiet">
              {[words.meta, ...words.effects].filter(Boolean).join(" · ")}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

type Loaded<T> =
  | { readonly state: "loading" }
  | { readonly state: "ready"; readonly data: T }
  | { readonly state: "denied" }
  | {
      readonly state: "failed";
      readonly message: string;
      readonly reference?: string;
    };

/**
 * The desk's decided matches, newest first, each with "Correct result",
 * and the corrections log under them. Reads again when the desk's version
 * moves. A role that may not record results reads the scores only; the log
 * is shown to the people the server shows it to.
 */
export function DeskResults({
  eventId,
  slug,
  timeZone,
  version,
  canCorrect,
  onDone,
}: {
  readonly eventId: string;
  readonly slug: string;
  readonly timeZone: string;
  /** The desk's version: a new one means a result may have changed. */
  readonly version: string;
  readonly canCorrect: boolean;
  readonly onDone: (words: string) => Promise<void>;
}) {
  const [matches, setMatches] = useState<Loaded<readonly DeskMatch[]>>({
    state: "loading",
  });
  const [log, setLog] = useState<Loaded<readonly CorrectionEntry[]>>({
    state: "loading",
  });
  const [target, setTarget] = useState<DeskMatch | null>(null);
  const [all, setAll] = useState(false);
  const online = useOnline();
  const load = useCallback(async () => {
    const unreachable = {
      ok: false as const,
      code: "failed" as const,
      message: "We couldn't reach Duna. Check your connection and try again.",
      reference: undefined,
    };
    const [decided, corrections] = await Promise.all([
      decidedMatchesAction({ sessionId: eventId, slug }).catch(
        () => unreachable,
      ),
      correctionsAction({ sessionId: eventId }).catch(() => unreachable),
    ]);
    // Offline: what is on screen stays, as the courts do.
    if (!decided.ok && !corrections.ok && !navigator.onLine) return;
    setMatches(
      decided.ok
        ? { state: "ready", data: decided.data }
        : {
            state: "failed",
            message: decided.message,
            ...(decided.reference ? { reference: decided.reference } : {}),
          },
    );
    setLog(
      corrections.ok
        ? { state: "ready", data: corrections.data }
        : corrections.code === "denied"
          ? { state: "denied" }
          : {
              state: "failed",
              message: corrections.message,
              ...(corrections.reference
                ? { reference: corrections.reference }
                : {}),
            },
    );
  }, [eventId, slug]);
  useEffect(() => {
    if (online) void load();
  }, [load, version, online]);

  const shown =
    matches.state === "ready"
      ? all
        ? matches.data
        : matches.data.slice(0, 6)
      : [];
  return (
    <section aria-labelledby="desk-results" className="ev-desk__results">
      <h2 className="ev-desk__h" id="desk-results">
        <span>Decided matches</span>
        {matches.state === "ready" ? (
          <span className="ev-num">{matches.data.length}</span>
        ) : null}
      </h2>
      {matches.state === "loading" ? (
        <div aria-busy>
          <Skeleton label="Loading decided matches" lines={3} />
        </div>
      ) : matches.state === "failed" ? (
        <ErrorState
          action={<Button onClick={() => void load()}>Try again</Button>}
          message={matches.message}
          reference={matches.reference}
          title="Decided matches didn't load"
        />
      ) : matches.state === "denied" ? null : matches.data.length === 0 ? (
        <EmptyState
          description="A match appears here when its result is in. That is where you correct one."
          title="No match is decided yet"
        />
      ) : (
        <>
          <ul className="ev-desk__decided">
            {shown.map((match) => (
              <li key={match.id}>
                <span className="ev-desk__who">
                  <strong>{matchTitle(match)}</strong>
                  <span>{versusWords(match)}</span>
                </span>
                <span className="ev-num">
                  {scoreWords(match) || (match.score?.forfeit ? "Forfeit" : "")}
                </span>
                {match.corrected ? (
                  <CorrectedMark
                    corrected={match.corrected}
                    timeZone={timeZone}
                  />
                ) : null}
                {canCorrect ? (
                  <Button
                    aria-label={`Correct result of ${match.label}, ${match.divisionName}`}
                    onClick={() => setTarget(match)}
                    size="sm"
                    variant="ghost"
                  >
                    Correct result
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
          {matches.data.length > shown.length ? (
            <Button onClick={() => setAll(true)} size="sm" variant="ghost">
              Show all {matches.data.length}
            </Button>
          ) : null}
        </>
      )}

      {log.state === "denied" ? null : (
        <>
          <h2 className="ev-desk__h">
            <span>Corrections log</span>
            {log.state === "ready" ? (
              <span className="ev-num">{log.data.length}</span>
            ) : null}
          </h2>
          {log.state === "loading" ? (
            <div aria-busy>
              <Skeleton label="Loading the corrections log" lines={2} />
            </div>
          ) : log.state === "failed" ? (
            <Notice
              action={
                <Button
                  onClick={() => void load()}
                  size="sm"
                  variant="secondary"
                >
                  Try again
                </Button>
              }
              role="status"
              tone="attention"
            >
              The corrections log didn&apos;t load.
              {log.reference ? (
                <ReferenceLine reference={log.reference} />
              ) : null}
            </Notice>
          ) : (
            <CorrectionsLog entries={log.data} timeZone={timeZone} />
          )}
        </>
      )}
      <CorrectResult
        eventId={eventId}
        onClose={() => setTarget(null)}
        onDone={(words) => void onDone(words)}
        target={target ? targetOf(target) : null}
        timeZone={timeZone}
      />
    </section>
  );
}
