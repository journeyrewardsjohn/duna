"use client";

/**
 * The onboarding's frame, shared by `/app/onboarding` and Settings → Find my
 * playing history: the page ground with Back / CrestSteps / Skip on top,
 * and each step as a Pane (the question on a Night Court Surface, the
 * answers on the ground as white cards, the actions at the foot), crossing
 * in on PaneTransition. Duna Live's language: `docs/design/tideline-5.md`.
 */
import {
  Button,
  CrestSteps,
  Glass,
  GlassCard,
  Icon,
  IconButton,
  PaneTransition,
  Surface,
} from "@duna/ui/tideline";
import type { ReactNode } from "react";
import "./onboarding.css";

/** CrestSteps' three phases. */
export const PHASES = ["You", "Your game", "Your rating"] as const;

/**
 * One step: the question and its lead on a Night Court Surface (with an
 * optional moment above the words and a mark beside them), the answers on
 * the ground, the actions at the foot.
 */
export function Pane({
  question,
  lead,
  moment,
  mark,
  heroDetail,
  visual,
  children,
  actions,
}: {
  readonly question: ReactNode;
  readonly lead?: ReactNode;
  /** A celebration or outcome mark above the question. */
  readonly moment?: ReactNode;
  /** A small mark beside the question (Instagram's glyph). */
  readonly mark?: ReactNode;
  /** More on the surface, under the lead. */
  readonly heroDetail?: ReactNode;
  /**
   * The step's picture, held on the surface as Duna Live holds its court
   * map: a white card in a glass frame (the starting rating, the Instagram
   * card).
   */
  readonly visual?: ReactNode;
  readonly children?: ReactNode;
  readonly actions: ReactNode;
}) {
  return (
    <div className="ro-pane">
      <Surface className="ro-hero" radius="panel" variant="night-court">
        {moment ? <div className="ro-hero__moment">{moment}</div> : null}
        <div className="ro-hero__head">
          <div className="ro-hero__words">
            <h1 className="ro-question" id="ro-question">
              {question}
            </h1>
            {lead ? <p className="ro-lead">{lead}</p> : null}
          </div>
          {mark}
        </div>
        {heroDetail}
        {visual ? (
          <Glass className="ro-hero__visual" variant="frame">
            <GlassCard>{visual}</GlassCard>
          </Glass>
        ) : null}
      </Surface>
      <div className="ro-controls">{children}</div>
      <div className="ro-actions">{actions}</div>
    </div>
  );
}

/** The stage: the page ground, Back / CrestSteps / Skip, and the step crossing in. */
export function Stage({
  phase,
  onBack,
  onSkip,
  transitionKey,
  direction,
  children,
}: {
  /** CrestSteps' phase; none on the intro. */
  readonly phase?: number;
  readonly onBack?: () => void;
  readonly onSkip?: () => void;
  readonly transitionKey: string;
  readonly direction: "forward" | "back";
  readonly children: ReactNode;
}) {
  return (
    <section
      aria-labelledby="ro-question"
      className="ro-stage"
      data-zone="athletic"
    >
      <header className="ro-top">
        <span className="ro-top__side">
          {onBack ? (
            <IconButton label="Back" onClick={onBack}>
              <Icon name="chevron-left" size="control" />
            </IconButton>
          ) : null}
        </span>
        {phase === undefined ? (
          <span />
        ) : (
          <CrestSteps
            className="ro-top__steps"
            current={phase}
            label="Duna Rating setup"
            steps={PHASES}
          />
        )}
        <span className="ro-top__side ro-top__side--end">
          {onSkip ? (
            <Button onClick={onSkip} size="sm" variant="ghost">
              Skip
            </Button>
          ) : null}
        </span>
      </header>
      <div className="ro-body">
        <PaneTransition
          className="ro-transition"
          direction={direction}
          transitionKey={transitionKey}
        >
          {children}
        </PaneTransition>
      </div>
    </section>
  );
}
