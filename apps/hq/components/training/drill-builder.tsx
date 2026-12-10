"use client";

import { SetupNeeded } from "@/components/shell/setup-needed";
import { hqHref } from "@duna/core/hq-routes";
import type {
  TrainingDrillsBuildResult,
  TrainingDrillsBuiltDrill,
  TrainingDrillsDetail,
} from "@duna/api";
import { Icon } from "@duna/ui/icons";
import {
  Button,
  Chip,
  FeatureOff,
  Field,
  Input,
  Notice,
  RallyLoader,
  Segmented,
  Textarea,
  useAction,
} from "@duna/ui/tideline";
import { ScenePlayer } from "@duna/ui/tideline/training-scene";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  buildDrillAction,
  saveDrillAction,
} from "@/app/(next)/(hq)/training/actions";
import { unwrap } from "../money/money-action-result";
import { reportFailure } from "../team/team-report";
import {
  currentFromDetail,
  DRILL_CHANGES,
  DRILL_STARTERS,
  type DrillScope,
  playersWords,
  saveInputFromBuilt,
  saveInputFromCopy,
} from "./drill-builder-model";
import type { DescribeState } from "./training-data";

type Questions = Extract<TrainingDrillsBuildResult, { kind: "questions" }>;
type BuildInput = Parameters<typeof buildDrillAction>[0];

const count = (value: number, one: string, many = `${one}s`) =>
  `${value.toLocaleString()} ${value === 1 ? one : many}`;

/**
 * The drill builder (H-DRILL). A coach describes a drill; Duna thinks it
 * through, asks only what it has to, then builds the whole drill: name,
 * description, focus, players, time, intensity, touches, how to run it,
 * how everyone stays busy and how it changes with fewer or more players,
 * drawn on the court. The coach changes it in words. Nothing is saved
 * until the coach saves.
 *
 * `existing` opens a saved drill to change (`mode: "edit"`, saving makes a
 * new version) or to copy (`mode: "copy"`, saving makes a private drill).
 */
export function DrillBuilder({
  state,
  demo,
  existing,
  mode = "new",
}: {
  readonly state: DescribeState;
  readonly demo: boolean;
  readonly existing?: TrainingDrillsDetail;
  readonly mode?: "new" | "edit" | "copy";
}) {
  const router = useRouter();
  const [words, setWords] = useState("");
  const [problem, setProblem] = useState<string>();
  const [asked, setAsked] = useState<Questions>();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [drill, setDrill] = useState<TrainingDrillsBuiltDrill>();
  const [change, setChange] = useState("");
  const [changes, setChanges] = useState<string[]>([]);
  const [scope, setScope] = useState<DrillScope>(
    existing && mode === "edit" && existing.scope === "club"
      ? "club"
      : "personal",
  );

  const build = useAction(
    async (_, input: BuildInput) => unwrap(await buildDrillAction(input)),
    {
      // Asking again right after an answer is deliberate (another wording).
      repeatGuardMs: 0,
      report: reportFailure("hq.training.build_drill_failed"),
      onSuccess: (result) => {
        if (result.kind === "questions") {
          setAsked(result);
          setAnswers({});
        } else {
          setAsked(undefined);
          setDrill(result.drill);
          setChange("");
        }
      },
    },
  );

  const save = useAction(
    async ({ idempotencyKey }) =>
      unwrap(
        await saveDrillAction(
          drill
            ? saveInputFromBuilt(drill, {
                scope,
                ...(existing && mode === "edit"
                  ? { drillId: existing.id }
                  : {}),
                ...(changes.length > 0
                  ? { changeNote: changes.join("; ") }
                  : {}),
                idempotencyKey,
              })
            : saveInputFromCopy(existing!, idempotencyKey),
        ),
      ),
    {
      report: reportFailure("hq.training.save_drill_failed"),
      messages: {
        success: (result) =>
          existing && mode === "edit"
            ? `Saved as version ${result.version}`
            : `${result.title} saved`,
      },
      onSuccess: (result) =>
        router.push(hqHref("trainingDrill", { drillId: result.id })),
    },
  );

  if (state === "missing" || state === "off") {
    return (
      <FeatureOff
        feature="Duna's drill builder"
        reason={
          state === "off"
            ? "It is switched off for your club."
            : "It isn't available here yet."
        }
      />
    );
  }
  if (state === "not-configured") {
    return (
      <SetupNeeded feature="Duna's drill builder" needs="Duna's AI service" />
    );
  }

  const working = build.showPending;
  const description = words.trim();

  const start = (skipQuestions = false) => {
    if (description.length < 12) {
      setProblem(
        "Say a little more: who is in it and what happens to the ball.",
      );
      return;
    }
    setProblem(undefined);
    setDrill(undefined);
    setChanges([]);
    void build.run({
      description,
      ...(skipQuestions ? { skipQuestions } : {}),
    });
  };

  const answer = () => {
    if (!asked) return;
    const given = asked.questions.flatMap((question) => {
      const value = answers[question.id]?.trim();
      return value ? [{ question: question.question, answer: value }] : [];
    });
    void build.run(
      given.length > 0
        ? { description, answers: given }
        : { description, skipQuestions: true },
    );
  };

  const revise = (instruction: string) => {
    const text = instruction.trim();
    if (text.length < 4) return;
    setChanges((list) => [...list, text].slice(-6));
    void build.run({
      description:
        description || existing?.summary || existing?.title || "Saved drill",
      revise: {
        instruction: text,
        current: drill ? drill.design : currentFromDetail(existing!),
      },
    });
  };

  const errors =
    drill?.validation.issues.filter((issue) => issue.level === "error") ?? [];
  const warnings =
    drill?.validation.issues.filter((issue) => issue.level === "warning") ?? [];

  return (
    <div className="db">
      {existing ? null : (
        <section aria-labelledby="db-describe" className="tr-card db-describe">
          <h2 className="tr-h2" id="db-describe">
            Describe the drill
          </h2>
          <form
            className="db-form"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              start();
            }}
          >
            <Field
              error={problem}
              hint={
                demo
                  ? "In the demo club Duna answers with one of its example drills."
                  : "Say it the way you'd tell another coach: who's in it, what happens to the ball, how long. Duna works out the rest and asks if something matters."
              }
              label="What happens in the drill?"
            >
              <Textarea
                autoResize
                maxLength={2000}
                onChange={(event) => {
                  setWords(event.currentTarget.value);
                  if (problem) setProblem(undefined);
                }}
                placeholder={DRILL_STARTERS[0]!.text}
                rows={3}
                value={words}
              />
            </Field>
            {description ? null : (
              <div className="db-starters">
                <span className="tr-quiet">Or start from one of these</span>
                <div className="tr-chips">
                  {DRILL_STARTERS.map((starter) => (
                    <Button
                      key={starter.label}
                      onClick={() => setWords(starter.text)}
                      size="sm"
                      variant="secondary"
                    >
                      {starter.label}
                    </Button>
                  ))}
                </div>
              </div>
            )}
            <div className="tr-actions">
              <Button
                disabled={working}
                loading={working && !asked && !drill}
                type="submit"
                variant="primary"
              >
                {drill || asked ? "Build it again" : "Build with Duna"}
              </Button>
            </div>
          </form>
        </section>
      )}

      {existing && !drill ? (
        <section aria-labelledby="db-existing" className="tr-card">
          <h2 className="tr-h2" id="db-existing">
            {existing.title}
          </h2>
          {existing.summary ? (
            <p className="tr-body">{existing.summary}</p>
          ) : null}
          {existing.scene ? (
            <ScenePlayer
              label={existing.title}
              scene={existing.scene.document}
            />
          ) : null}
          {mode === "copy" ? (
            <div className="tr-actions">
              <Button
                disabled={working}
                loading={save.showPending}
                onClick={() => void save.run()}
                variant="primary"
              >
                Save the copy as it is
              </Button>
            </div>
          ) : null}
        </section>
      ) : null}

      {working ? (
        <div className="tr-card db-working" role="status">
          <RallyLoader
            label={
              asked || drill
                ? "Duna is building the drill"
                : "Duna is reading your drill"
            }
            size="sm"
          />
          <div>
            <p className="tr-h3">
              {drill || existing
                ? "Duna is changing the drill"
                : "Duna is thinking it through"}
            </p>
            <p className="tr-quiet">
              Who stands where, every contact of one rep, what the players who
              are waiting do, then a check on the court. This can take a minute.
              Nothing is saved.
            </p>
          </div>
        </div>
      ) : null}

      {build.status === "error" && !working ? (
        <p className="tr-problem" role="alert">
          <Icon name="alert" size="inline" />
          {build.error instanceof Error
            ? build.error.message
            : "Duna couldn't build that drill. Try again."}
        </p>
      ) : null}

      {asked && !working ? (
        <section aria-labelledby="db-ask" className="tr-card db-ask">
          <h2 className="tr-h2" id="db-ask">
            Before Duna builds it
          </h2>
          <div className="db-read">
            <h3 className="tr-h3">How Duna read it</h3>
            <ul className="tr-list">
              {asked.understanding.map((sentence) => (
                <li key={sentence}>{sentence}</li>
              ))}
            </ul>
          </div>
          {asked.questions.map((question) => (
            <fieldset className="db-question" key={question.id}>
              <legend className="tr-h3">{question.question}</legend>
              <p className="tr-quiet">{question.why}</p>
              <div className="tr-chips">
                {question.options.map((option) => (
                  <Button
                    aria-pressed={answers[question.id] === option}
                    key={option}
                    onClick={() =>
                      setAnswers((all) => ({ ...all, [question.id]: option }))
                    }
                    size="sm"
                    variant={
                      answers[question.id] === option ? "primary" : "secondary"
                    }
                  >
                    {option}
                  </Button>
                ))}
              </div>
              <Input
                aria-label={`${question.question} Your own answer`}
                maxLength={300}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  setAnswers((all) => ({ ...all, [question.id]: value }));
                }}
                placeholder="Or say it your way"
                value={
                  question.options.includes(answers[question.id] ?? "")
                    ? ""
                    : (answers[question.id] ?? "")
                }
              />
            </fieldset>
          ))}
          <div className="tr-actions">
            <Button onClick={answer} variant="primary">
              Build the drill
            </Button>
            <Button onClick={() => start(true)} variant="ghost">
              Skip, use your best guess
            </Button>
          </div>
        </section>
      ) : null}

      {drill ? (
        <BuiltDrill
          drill={drill}
          errors={errors.map((issue) => issue.message)}
          warnings={warnings.map((issue) => issue.message)}
        />
      ) : null}

      {(drill || existing) && !working ? (
        <section aria-labelledby="db-change" className="tr-card db-change">
          <h2 className="tr-h2" id="db-change">
            Tell Duna what to change
          </h2>
          <form
            className="db-form"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              revise(change);
            }}
          >
            <Field
              hint="Duna keeps everything you don't mention."
              label="What should be different?"
            >
              <Textarea
                autoResize
                maxLength={1000}
                onChange={(event) => setChange(event.currentTarget.value)}
                placeholder="We only have 3 players today, and I want a point for every pass on target."
                rows={2}
                value={change}
              />
            </Field>
            <div className="tr-chips">
              {DRILL_CHANGES.map((label) => (
                <Button
                  key={label}
                  onClick={() => revise(label)}
                  size="sm"
                  variant="secondary"
                >
                  {label}
                </Button>
              ))}
            </div>
            <div className="tr-actions">
              <Button
                disabled={change.trim().length < 4}
                type="submit"
                variant="secondary"
              >
                Update the drill
              </Button>
            </div>
          </form>
        </section>
      ) : null}

      {drill && !working ? (
        <section aria-labelledby="db-save" className="tr-card db-save">
          <h2 className="tr-h2" id="db-save">
            {existing && mode === "edit" ? "Save a new version" : "Save it"}
          </h2>
          {existing && mode === "edit" ? (
            <p className="tr-quiet">
              Practice plans keep the version they already use.
            </p>
          ) : (
            <Segmented
              aria-label="Who sees it"
              onValueChange={(value) => setScope(value as DrillScope)}
              options={[
                { value: "personal", label: "Private to me" },
                { value: "club", label: "Our club" },
              ]}
              value={scope}
            />
          )}
          {errors.length > 0 ? (
            <p className="tr-problem" role="alert">
              <Icon name="alert" size="inline" />
              The court drawing has a problem, so this can't be saved yet. Ask
              Duna to fix it above.
            </p>
          ) : null}
          <div className="tr-actions">
            <Button
              disabled={errors.length > 0}
              loading={save.showPending}
              onClick={() => void save.run()}
              variant="primary"
            >
              Save drill
            </Button>
            {existing ? null : (
              <Button
                onClick={() => {
                  setDrill(undefined);
                  setAsked(undefined);
                  setChanges([]);
                  setWords("");
                }}
                variant="ghost"
              >
                Start over
              </Button>
            )}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function Lines({
  title,
  items,
  ordered,
}: {
  readonly title: string;
  readonly items: readonly string[];
  readonly ordered?: boolean;
}) {
  if (items.length === 0) return null;
  const List = ordered ? "ol" : "ul";
  return (
    <div className="db-block">
      <h3 className="tr-h3">{title}</h3>
      <List className="tr-list">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </List>
    </div>
  );
}

function Words({
  title,
  text,
}: {
  readonly title: string;
  readonly text: string;
}) {
  if (!text.trim()) return null;
  return (
    <div className="db-block">
      <h3 className="tr-h3">{title}</h3>
      <p className="tr-body">{text}</p>
    </div>
  );
}

/** The drill Duna built, laid out to be run from the page. */
function BuiltDrill({
  drill,
  errors,
  warnings,
}: {
  readonly drill: TrainingDrillsBuiltDrill;
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
}) {
  const { details, load } = drill;
  const sizes = (
    items: readonly { players: number; change: string }[],
  ): string[] =>
    items.map((item) => `${count(item.players, "player")}: ${item.change}`);
  return (
    <section
      aria-label={`${details.title}: the drill Duna built`}
      className="db-built"
    >
      <header className="tr-card db-head">
        <div className="tr-chips">
          <Chip kind="taxonomy">{details.focus}</Chip>
          <Chip kind="taxonomy">{details.level}</Chip>
          <Chip kind="taxonomy">
            {details.court === "indoor" ? "Indoor" : "Beach"}
          </Chip>
          {drill.source === "demo" ? (
            <Chip kind="status">Demo example</Chip>
          ) : null}
        </div>
        <h2 className="db-title">{details.title}</h2>
        <p className="tr-body">{details.summary}</p>
        <dl className="tr-figures db-figures">
          <div className="tr-figure">
            <dt>Players</dt>
            <dd>{playersWords(details.players)}</dd>
          </div>
          <div className="tr-figure">
            <dt>Time</dt>
            <dd>{details.durationMinutes} min</dd>
          </div>
          <div className="tr-figure">
            <dt>Intensity</dt>
            <dd>{details.intensity} of 10</dd>
          </div>
          <div className="tr-figure">
            <dt>Touches, each player</dt>
            <dd>
              {load.touchesPerRep > 0
                ? `About ${load.touchesPerPlayer.toLocaleString()}`
                : "Not counted"}
            </dd>
          </div>
        </dl>
        {load.touchesPerRep > 0 ? (
          <p className="tr-quiet">
            {`${count(load.touchesPerRep, "touch", "touches")} a rep, a rep about every ${count(load.repSeconds, "second")}: about ${count(load.touches, "touch", "touches")}${load.jumps > 0 ? ` and ${count(load.jumps, "jump")}` : ""} in ${details.durationMinutes} minutes (${load.touchesPerPlayerPerMinute} a minute for each player). An estimate for planning, counted from the drawing.`}
          </p>
        ) : null}
      </header>

      {errors.length === 0 ? (
        <ScenePlayer
          autoPlay
          label={`${details.title}: one rep`}
          scene={drill.scene}
        />
      ) : (
        <Notice
          title="Duna couldn't get the court drawing right"
          tone="attention"
        >
          <ul className="tr-list">
            {errors.map((message) => (
              <li key={message}>{message}</li>
            ))}
          </ul>
          The written drill below is complete. Ask Duna to redraw it, or say
          more about who stands where.
        </Notice>
      )}

      <div className="db-columns">
        <div className="tr-card">
          <h2 className="tr-h2">Run it</h2>
          <Words text={details.setup} title="Set-up" />
          <Lines items={details.howToRun} ordered title="How to run it" />
          <Words text={details.rotationRule} title="Rotation" />
          <Words text={details.scoring} title="Scoring" />
          <Lines items={details.successCriteria} title="It's working when" />
          <Lines items={details.equipment} title="Equipment" />
        </div>
        <div className="tr-card">
          <h2 className="tr-h2">Coach it</h2>
          <Lines items={details.coachingCues} title="Cues" />
          <Lines items={details.commonErrors} title="Common errors" />
          <Words text={details.variations.easier} title="Make it easier" />
          <Words text={details.variations.harder} title="Make it harder" />
          <Lines items={details.safety} title="Safety" />
        </div>
        <div className="tr-card">
          <h2 className="tr-h2">Everyone stays busy</h2>
          <p className="tr-body">{details.engagement.summary}</p>
          <Lines
            items={details.engagement.jobs.map(
              (item) => `${item.role}: ${item.job}`,
            )}
            title="Jobs while waiting"
          />
          <p className="tr-quiet">
            {details.engagement.longestWaitSeconds > 0
              ? `Longest wait without a job: about ${count(details.engagement.longestWaitSeconds, "second")}.`
              : "Nobody waits without a job."}
          </p>
        </div>
        <div className="tr-card">
          <h2 className="tr-h2">Other group sizes</h2>
          <Lines
            items={sizes(details.variations.fewerPlayers)}
            title="With fewer players"
          />
          <Lines
            items={sizes(details.variations.morePlayers)}
            title="With more players"
          />
        </div>
      </div>

      {drill.understanding.length + drill.assumptions.length > 0 ||
      warnings.length > 0 ? (
        <details className="tr-card db-thinking">
          <summary className="tr-h3">How Duna got here</summary>
          <Lines items={drill.understanding} title="How Duna read it" />
          <Lines items={drill.assumptions} title="What Duna assumed" />
          <Lines items={warnings} title="Worth checking on the court" />
        </details>
      ) : null}
    </section>
  );
}
