"use client";

import { SetupNeeded } from "@/components/shell/setup-needed";
import type { TrainingDrillsInterpretation } from "@duna/api";
import { Icon } from "@duna/ui/icons";
import { Button, FeatureOff, ProposalCard, useAction } from "@duna/ui/tideline";
import { useState } from "react";
import { interpretDrillAction } from "@/app/(next)/(hq)/training/actions";
import { unwrap } from "../money/money-action-result";
import { reportFailure } from "../team/team-report";
import type { DrillInfo } from "./drill-editor-model";
import {
  placeWords,
  type SceneDoc,
  slotsOf,
  stepsOf,
  stepWords,
  thingsOf,
} from "./scene-draft";
import type { DescribeState } from "./training-data";

/** The drawing in words, as the coach would say it: who starts where, then each step. */
export function drawingWords(doc: SceneDoc): string {
  const people = slotsOf(doc).map(
    (slot) =>
      `${slot.label}${slot.role && slot.role !== slot.label ? ` (${slot.role})` : ""} starts at ${placeWords(doc, slot.id)}.`,
  );
  const things = thingsOf(doc).map(
    (thing) => `${thing.label} at ${placeWords(doc, thing.id)}.`,
  );
  const steps = stepsOf(doc).map((_, index) => stepWords(doc, index));
  return [...people, ...things, ...steps].join("\n").slice(0, 4000);
}

const short = (text: string, max = 160) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

/**
 * "Write the coaching notes" (H-DRILL): the classic editor's "Interpret
 * with Sol". Duna reads the drawing (in words) and the coach's notes and
 * proposes the purpose, summary, coaching points, success criteria and how
 * to run, simplify and progress it. Shown as a before / after; "Use these
 * words" puts them in the details (undo takes them back). Saves nothing.
 */
export function DrillInterpret({
  state,
  demo,
  doc,
  info,
  onAccept,
}: {
  readonly state: DescribeState;
  readonly demo: boolean;
  readonly doc: SceneDoc;
  readonly info: DrillInfo;
  readonly onAccept: (patch: Partial<DrillInfo>) => void;
}) {
  const [written, setWritten] = useState<TrainingDrillsInterpretation>();
  const [accepted, setAccepted] = useState(false);
  const write = useAction(
    async () =>
      unwrap(
        await interpretDrillAction({
          title: info.title.trim().slice(0, 160),
          drawing: drawingWords(doc),
          ...(info.description.trim()
            ? { notes: info.description.trim().slice(0, 2000) }
            : {}),
          ...(info.focus.trim() ? { focus: info.focus.trim() } : {}),
          ...(info.level.trim() ? { level: info.level.trim() } : {}),
          durationMinutes: Math.min(480, Math.max(1, info.minutes ?? 15)),
          players: {
            min: Math.max(1, info.minPlayers ?? 1),
            max: Math.max(info.minPlayers ?? 1, info.maxPlayers ?? 1),
            recommended: Math.max(1, info.recommended ?? 1),
          },
          intensity: Math.min(10, Math.max(1, info.intensity ?? 5)),
        }),
      ),
    {
      repeatGuardMs: 0,
      report: reportFailure("hq.training.interpret_drill_failed"),
      onSuccess: (result) => {
        setAccepted(false);
        setWritten(result);
      },
    },
  );

  if (state === "missing") return null;
  if (state === "off") {
    return (
      <FeatureOff
        compact
        feature="Duna writing the coaching notes"
        reason="It is switched off for your club. Write them yourself below."
      />
    );
  }
  if (state === "not-configured") {
    return (
      <SetupNeeded
        compact
        feature="Duna writing the coaching notes"
        needs="Duna's AI service"
      />
    );
  }

  const patch: Partial<DrillInfo> | undefined = written
    ? {
        ...(written.summary ? { summary: written.summary } : {}),
        ...(written.purpose ? { purpose: written.purpose } : {}),
        ...(written.coachingCues.length > 0
          ? { cues: written.coachingCues.join("\n") }
          : {}),
        ...(written.successCriteria
          ? { successCriteria: written.successCriteria }
          : {}),
        ...(written.variations ? { description: written.variations } : {}),
      }
    : undefined;

  return (
    <div className="de-interpret">
      <div className="tr-actions">
        <Button
          disabled={stepsOf(doc).length === 0}
          loading={write.showPending}
          onClick={() => void write.run()}
          size="sm"
          variant="secondary"
        >
          Write the coaching notes with Duna
        </Button>
        <span className="tr-quiet">
          {demo
            ? "In the demo club Duna writes back your drawing's steps without its AI."
            : "Duna reads your drawing and notes. Nothing changes until you use its words."}
        </span>
      </div>
      <p className="tr-quiet" role="status">
        {written
          ? "Duna's coaching notes are ready to review below."
          : accepted
            ? "Duna's words are in the details. Nothing is saved until you save."
            : ""}
      </p>
      {write.status === "error" ? (
        <p className="tr-problem" role="alert">
          <Icon name="alert" size="inline" />
          {write.error instanceof Error
            ? write.error.message
            : "Duna couldn't write the notes. Try again."}
        </p>
      ) : null}
      {written && patch ? (
        <ProposalCard
          actions={
            <>
              <Button
                onClick={() => {
                  onAccept(patch);
                  setWritten(undefined);
                  setAccepted(true);
                }}
                size="sm"
                variant="primary"
              >
                Use these words
              </Button>
              <Button
                onClick={() => setWritten(undefined)}
                size="sm"
                variant="ghost"
              >
                Discard
              </Button>
            </>
          }
          affected="Using them fills the details below; undo takes them back. Nothing is saved until you save the drill."
          aria-label="Duna's coaching notes"
          changes={[
            {
              label: "Purpose",
              ...(info.purpose ? { before: short(info.purpose) } : {}),
              ...(patch.purpose
                ? { after: short(patch.purpose) }
                : { after: short(info.purpose) || undefined }),
            },
            {
              label: "Coaching points",
              ...(info.cues
                ? { before: short(info.cues.replaceAll("\n", " · ")) }
                : {}),
              after: patch.cues
                ? short(patch.cues.replaceAll("\n", " · "))
                : short(info.cues.replaceAll("\n", " · ")) || undefined,
            },
            {
              label: "Success looks like",
              ...(info.successCriteria
                ? { before: short(info.successCriteria) }
                : {}),
              after: patch.successCriteria
                ? short(patch.successCriteria)
                : short(info.successCriteria) || undefined,
            },
            {
              label: "Variations and notes",
              ...(info.description ? { before: short(info.description) } : {}),
              after: patch.description
                ? short(patch.description.replaceAll("\n", " · "))
                : short(info.description) || undefined,
            },
          ]}
          reason={written.summary || undefined}
          role="region"
          source={written.source === "demo" ? "Ask Duna (demo)" : "Ask Duna"}
          title="Coaching notes for your drawing"
        />
      ) : null}
    </div>
  );
}
