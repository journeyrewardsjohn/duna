"use client";

/**
 * The onboarding's frame, shared by `/app/onboarding` and Settings → Find my
 * playing history: always dark (the Night Court ground, whatever the app's
 * theme), Back / CrestSteps / Skip on top, and each step as a Pane (the
 * question as a plain Jost header, the answers as cards with hairlines, the
 * actions at the foot), crossing in on PaneTransition.
 */
import {
  Button,
  CrestSteps,
  Glass,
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
 * One step: the question as the page's own header (the screen's one Jost
 * title and its line, on the ground), the step's picture under it in a card
 * (the starting rating, the Instagram card), the answers, the actions at the
 * foot. A rich moment (the playing history found, the starting rating)
 * brings its own `MeshHero` instead of the header.
 */
export function Pane({
  question,
  lead,
  mark,
  heroDetail,
  visual,
  hero,
  children,
  actions,
}: {
  /**
   * A rich moment's own hero (`MeshHero`): it carries the step's title, so
   * no header is drawn above it.
   */
  readonly hero?: ReactNode;
  readonly question?: ReactNode;
  readonly lead?: ReactNode;
  /** A small mark beside the question (Instagram's glyph). */
  readonly mark?: ReactNode;
  /** More under the line. */
  readonly heroDetail?: ReactNode;
  /** The step's picture, in a card under the header. */
  readonly visual?: ReactNode;
  readonly children?: ReactNode;
  readonly actions: ReactNode;
}) {
  const head = (
    <div className="ro-hero__head">
      <div className="ro-hero__words">
        <h1 className="ro-question" id="ro-question">
          {question}
        </h1>
        {lead ? <p className="ro-lead">{lead}</p> : null}
      </div>
      {mark}
    </div>
  );
  return (
    <div className="ro-pane">
      <div className="ro-hero">
        {hero ?? (
          <>
            {head}
            {heroDetail}
          </>
        )}
        {visual ? (
          <div className="ro-card ro-hero__visual">{visual}</div>
        ) : null}
      </div>
      <div className="ro-controls">{children}</div>
      <div className="ro-actions">{actions}</div>
    </div>
  );
}

/**
 * The Night Court mesh hero, Duna Live's "Your next match" card, kept for a
 * rich moment and never as a backdrop behind a question: a small eyebrow,
 * the screen's Jost title, a big figure, one supporting line, a glass chip
 * and the step's picture in a glass panel. A celebration's mark and powder
 * bloom in its corner.
 */
export function MeshHero({
  eyebrow,
  title,
  figure,
  line,
  chip,
  panel,
  moment,
}: {
  readonly eyebrow?: ReactNode;
  readonly title: ReactNode;
  readonly figure?: ReactNode;
  readonly line?: ReactNode;
  readonly chip?: ReactNode;
  readonly panel?: ReactNode;
  readonly moment?: ReactNode;
}) {
  return (
    <Surface className="ro-mesh" radius="panel" variant="night-court">
      {moment ? <div className="ro-mesh__moment">{moment}</div> : null}
      {eyebrow ? <p className="ro-mesh__eyebrow">{eyebrow}</p> : null}
      <h1 className="ro-question ro-mesh__title" id="ro-question">
        {title}
      </h1>
      {figure ? <p className="ro-mesh__figure">{figure}</p> : null}
      {line ? <p className="ro-mesh__line">{line}</p> : null}
      {chip ? (
        <Glass className="ro-mesh__chip" variant="compact">
          {chip}
        </Glass>
      ) : null}
      {panel ? <Glass className="ro-mesh__panel">{panel}</Glass> : null}
    </Surface>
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
    // Always dark (owner, 8 December 2026: "I guess I like dark better"),
    // whatever the app's theme: the stage scopes Tideline's dark tokens.
    <section
      aria-labelledby="ro-question"
      className="td ro-stage"
      data-theme="dark"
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
