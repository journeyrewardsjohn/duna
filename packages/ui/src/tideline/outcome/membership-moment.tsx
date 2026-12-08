"use client";

import type { CSSProperties, ReactNode } from "react";
import { cx } from "../base/cx";
import { memberNumberText, type PowderTone } from "./celebration-core";
import { useCountUp } from "./count-up";
import { PowderBurst } from "./powder-burst";

export interface MembershipMomentProps {
  /** The club, as it names itself. */
  clubName: string;
  /** The club's mark (its logo or monogram), drawn by the caller. */
  clubMark?: ReactNode;
  /**
   * The club's colour for the ground (a CSS colour deep enough to carry
   * white text). Default Night court.
   */
  clubColour?: string;
  /** The member's name as the card shows it (first name + initial for a junior). */
  memberName: string;
  /** Counts up to this as the card lands. */
  memberNumber: number;
  /** "Founding member", "Member since Dec 2026". */
  detail?: ReactNode;
  /** The powder that lands with the card; `false` for none. Default Golden hour. */
  powder?: PowderTone | false;
  /** The club's own colours for the powder (replaces the tone). */
  powderColours?: readonly string[];
  /** False: the finished card, nothing moves (a page showing a past moment). */
  play?: boolean;
  /** Change it to play again. */
  replayKey?: string | number;
  /** What sits under the card (a share button, "Open the club"). */
  children?: ReactNode;
  className?: string;
}

/** The moment's beats, ms. */
export const MEMBERSHIP_TIMING = {
  /** The line draws across (Rise). */
  line: 0,
  /** The card rises over the line. */
  card: 220,
  /** The name, letter by letter. */
  name: 520,
  letterStagger: 34,
  /** The number starts counting. */
  count: 640,
  /** The powder blooms behind the card as it lands. */
  powder: 760,
} as const;

/**
 * Becoming a member, in its own way: on the club's ground a line draws
 * across, the membership card rises over it, the member's name sets letter
 * by letter, the member number counts up and settles, and a powder burst in
 * the club's colours blooms behind the card and dissipates. Words are in
 * the DOM from the first frame (the letters are a visual layer over the
 * full name). Reduced motion: the finished card on its ground, with a still
 * cloud.
 */
export function MembershipMoment({
  clubName,
  clubMark,
  clubColour,
  memberName,
  memberNumber,
  detail,
  powder = "golden",
  powderColours,
  play = true,
  replayKey,
  children,
  className,
}: MembershipMomentProps) {
  const shown = useCountUp(memberNumber, {
    delayMs: MEMBERSHIP_TIMING.count,
    still: !play,
    replayKey,
  });
  return (
    <div
      className={cx(
        "td-membership",
        !play && "td-membership--still",
        className,
      )}
      key={replayKey}
      style={
        clubColour
          ? ({ "--td-membership-ground": clubColour } as CSSProperties)
          : undefined
      }
    >
      <div className="td-membership__stage">
        {powder !== false ? (
          <PowderBurst
            className="td-membership__powder"
            colours={powderColours}
            delayMs={MEMBERSHIP_TIMING.powder}
            replayKey={replayKey}
            size={520}
            still={!play}
            tone={powder}
          />
        ) : null}
        <span aria-hidden className="td-membership__line" />
        <div className="td-membership__card">
          <div className="td-membership__club">
            {clubMark ? (
              <span className="td-membership__mark">{clubMark}</span>
            ) : null}
            <span className="td-membership__club-name">{clubName}</span>
          </div>
          <p className="td-membership__name">
            <span className="td-sr">{memberName}</span>
            <span aria-hidden>
              {Array.from(memberName).map((letter, index) => (
                <span
                  className="td-membership__letter"
                  key={index}
                  style={
                    {
                      "--td-letter-delay": `${MEMBERSHIP_TIMING.name + index * MEMBERSHIP_TIMING.letterStagger}ms`,
                    } as CSSProperties
                  }
                >
                  {letter === " " ? " " : letter}
                </span>
              ))}
            </span>
          </p>
          <div className="td-membership__foot">
            {detail ? (
              <span className="td-membership__detail">{detail}</span>
            ) : null}
            <span className="td-membership__number">
              <span className="td-sr">{memberNumberText(memberNumber)}</span>
              <span aria-hidden>{memberNumberText(shown)}</span>
            </span>
          </div>
        </div>
      </div>
      {children ? <div className="td-membership__after">{children}</div> : null}
    </div>
  );
}
