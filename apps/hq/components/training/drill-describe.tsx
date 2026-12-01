"use client";

import { SetupNeeded } from "@/components/shell/setup-needed";
import type { TrainingDrillsProposal } from "@duna/api";
import { Icon } from "@duna/ui/icons";
import {
  Button,
  FeatureOff,
  Field,
  Notice,
  ProposalCard,
  RallyLoader,
  Textarea,
  useAction,
} from "@duna/ui/tideline";
import { ScenePlayer } from "@duna/ui/tideline/training-scene";
import { useState } from "react";
import { describeDrillAction } from "@/app/(next)/(hq)/training/actions";
import { unwrap } from "../money/money-action-result";
import { reportFailure } from "../team/team-report";
import type { DrillInfo } from "./drill-editor-model";
import { stepsOf } from "./scene-draft";
import type { DescribeState } from "./training-data";

const EXAMPLE =
  "3 player serve receive, passer rotates after each ball, 15 minutes, intermediate";

/**
 * "Describe a drill" (H-DRILL), Ask Duna in the editor: the coach writes
 * what they want; Duna proposes a drawing, shown playing, with what it
 * assumed. "Use this drill" puts it in the editor (undo takes it back);
 * nothing is saved until the coach saves the drill. Discard drops it.
 */
export function DrillDescribe({
  state,
  demo,
  current,
  onAccept,
}: {
  readonly state: DescribeState;
  readonly demo: boolean;
  /** The editor's words now, for the before / after. */
  readonly current: DrillInfo;
  readonly onAccept: (proposal: TrainingDrillsProposal) => void;
}) {
  const [words, setWords] = useState("");
  const [problem, setProblem] = useState<string>();
  const [proposal, setProposal] = useState<TrainingDrillsProposal>();
  const [accepted, setAccepted] = useState(false);
  const describe = useAction(
    async (_, text: string) => unwrap(await describeDrillAction(text)),
    {
      // Asking again right after an answer is deliberate (another wording).
      repeatGuardMs: 0,
      report: reportFailure("hq.training.describe_drill_failed"),
      // Announced in place (the proposal and a polite status), never by a
      // toast that could sit over "Use this drill".
      onSuccess: (result) => {
        setAccepted(false);
        setProposal(result);
      },
    },
  );

  if (state === "missing") {
    return (
      <FeatureOff
        compact
        feature="Describing a drill"
        reason="It isn't available here yet. Draw the drill on the court instead."
      />
    );
  }
  if (state === "off") {
    return (
      <FeatureOff
        compact
        feature="Describing a drill"
        reason="It is switched off for your club. Draw the drill on the court instead."
      />
    );
  }
  if (state === "not-configured") {
    return (
      <SetupNeeded
        compact
        feature="Describing a drill"
        needs="Duna's AI service"
      />
    );
  }

  const steps = proposal ? stepsOf(proposal.scene).length : 0;
  const errors = proposal
    ? proposal.validation.issues.filter((issue) => issue.level === "error")
    : [];
  const warnings = proposal
    ? proposal.validation.issues.filter((issue) => issue.level === "warning")
    : [];

  return (
    <section aria-labelledby="de-describe" className="tr-card de-describe">
      <h2 className="tr-h2" id="de-describe">
        Describe a drill
      </h2>
      <form
        className="de-describe__form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const text = words.trim();
          if (text.length < 20) {
            setProblem(`Say a little more, like “${EXAMPLE}”.`);
            return;
          }
          setProblem(undefined);
          void describe.run(text);
        }}
      >
        <Field
          error={problem}
          hint={
            demo
              ? "In the demo club Duna answers with one of its example drills."
              : "Who, how many, what happens to the ball, how long and what level. Duna proposes; nothing is saved until you save."
          }
          label="What should the drill do?"
        >
          <Textarea
            autoResize
            maxLength={2000}
            onChange={(event) => {
              setWords(event.currentTarget.value);
              if (problem) setProblem(undefined);
            }}
            placeholder={EXAMPLE}
            rows={2}
            value={words}
          />
        </Field>
        <Button
          loading={describe.showPending}
          type="submit"
          variant="secondary"
        >
          Draft it with Duna
        </Button>
      </form>
      {describe.showPending ? (
        <div className="de-describe__working" role="status">
          <RallyLoader label="Duna is drawing the drill" size="sm" />
          <p className="tr-quiet">
            Duna is drawing the drill. Nothing is saved.
          </p>
        </div>
      ) : null}
      {describe.status === "error" ? (
        <p className="tr-problem" role="alert">
          <Icon name="alert" size="inline" />
          {describe.error instanceof Error
            ? describe.error.message
            : "Duna couldn't draft that drill. Try again."}
        </p>
      ) : null}
      <p className="tr-quiet" role="status">
        {proposal
          ? `Duna proposes ${proposal.details.title}. Review it below.`
          : accepted
            ? "Duna's drill is in the editor below. Change anything; nothing is saved until you save."
            : ""}
      </p>
      {proposal ? (
        <div
          aria-label="Duna's proposed drill"
          className="de-proposal"
          role="region"
        >
          <ProposalCard
            actions={
              <>
                <Button
                  disabled={errors.length > 0}
                  onClick={() => {
                    onAccept(proposal);
                    setProposal(undefined);
                    setAccepted(true);
                    setWords("");
                  }}
                  size="sm"
                  variant="primary"
                >
                  Use this drill
                </Button>
                <Button
                  onClick={() => setProposal(undefined)}
                  size="sm"
                  variant="ghost"
                >
                  Discard
                </Button>
              </>
            }
            affected="Using it puts it in the editor below, where you can change anything. Nothing is saved until you save the drill."
            changes={[
              {
                label: "Name",
                ...(current.title ? { before: current.title } : {}),
                after: proposal.details.title,
              },
              {
                label: "Focus",
                ...(current.focus ? { before: current.focus } : {}),
                after: proposal.details.focus,
              },
              {
                label: "Players",
                after: `${proposal.details.players.min}–${proposal.details.players.max}, best with ${proposal.details.players.recommended}`,
              },
              {
                label: "Length",
                after: `${proposal.details.durationMinutes} min, ${proposal.details.level}`,
              },
              {
                label: "Drawing",
                before: "Yours",
                after: `${steps} ${steps === 1 ? "step" : "steps"}`,
              },
            ]}
            reason={proposal.details.summary || undefined}
            source={proposal.source === "demo" ? "Ask Duna (demo)" : "Ask Duna"}
            title={proposal.details.title}
          />
          {errors.length === 0 ? (
            <ScenePlayer
              autoPlay
              label={`${proposal.details.title}: Duna's proposal`}
              scene={proposal.scene}
            />
          ) : null}
          <div className="de-proposal__notes">
            <h3 className="tr-h3">What Duna assumed</h3>
            <ul aria-label="What Duna assumed" className="tr-list">
              {proposal.assumptions.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            {errors.length > 0 ? (
              <Notice
                title="Duna's drawing has problems, so it can't be used as it is"
                tone="attention"
              >
                <ul className="tr-list">
                  {errors.map((issue) => (
                    <li key={issue.message}>{issue.message}</li>
                  ))}
                </ul>
                Try describing who stands where and where the ball goes.
              </Notice>
            ) : warnings.length > 0 ? (
              <details className="de-proposal__warnings">
                <summary>{`${warnings.length} ${warnings.length === 1 ? "thing" : "things"} worth checking`}</summary>
                <ul className="tr-list">
                  {warnings.map((issue) => (
                    <li key={issue.message}>{issue.message}</li>
                  ))}
                </ul>
              </details>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}
