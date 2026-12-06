"use client";

import type { CSSProperties, ReactNode } from "react";
import { cx } from "../base/cx";
import {
  arrangePlacings,
  medalFor,
  ordinal,
  placeLabel,
  placeWords,
  type Placing,
  type PowderTone,
} from "./celebration-core";
import { MedalArt } from "./medal";
import { medalLabel } from "./medal-art";
import { PowderBurst } from "./powder-burst";

/** 32, 44, 72 or 144 px across (the medal is 1.28 times as tall). */
export type MedalSize = "sm" | "md" | "lg" | "xl";

export interface PlaceMedalProps {
  place: number;
  /**
   * Whether the result is final. A medal is never drawn before it is: a
   * place that may still change shows the quiet treatment.
   */
  final: boolean;
  size?: MedalSize;
  /** Shared with another placing ("3rd, shared"; "T-5th" on a chip). */
  tied?: boolean;
  /**
   * The ribbon's colour: the event's or the club's, `#rrggbb`. Default
   * Night court. Solar is refused (it is for live only).
   */
  ribbon?: string | null;
  /**
   * The medal has just arrived: a band of light crosses its face, once.
   * Reduced motion keeps the still highlight.
   */
  arrive?: boolean;
  className?: string;
}

/**
 * A place, as a medal: gold, silver or bronze for 1st to 3rd on a final
 * result. One drawing (`MedalArt`, from `medal-art.ts`): a disc with the
 * Crest and the numeral in Geist (Jost never sets a numeral), hung from a
 * ribbon. From 4th down, and for any place that is not final yet, it is
 * quiet: the ordinal in an outlined pill, no metal. It does not move, apart
 * from the one sheen when `arrive` is set; `Podium` gives it its landing.
 */
export function PlaceMedal({
  place,
  final,
  size = "md",
  tied = false,
  ribbon,
  arrive = false,
  className,
}: PlaceMedalProps) {
  const medal = final ? medalFor(place) : null;
  const words = placeWords(place, final);
  if (!medal) {
    return (
      <span
        aria-label={tied ? `Tied ${words}` : words}
        className={cx(
          "td-place",
          `td-place--${size}`,
          !final && "td-place--provisional",
          className,
        )}
        role="img"
      >
        <span aria-hidden>{placeLabel({ place, tied })}</span>
      </span>
    );
  }
  return (
    <span
      aria-label={tied ? `${words}, shared` : words}
      className={cx(
        "td-medal",
        `td-medal--${medal}`,
        `td-medal--${size}`,
        arrive && "td-medal--arrive",
        className,
      )}
      data-medal={medal}
      role="img"
    >
      <MedalArt
        place={place}
        ribbon={ribbon}
        sheen={arrive}
        size="var(--td-medal-size)"
      />
      {tied && size !== "sm" ? (
        <span aria-hidden className="td-medal__shared">
          {medalLabel(place, true)}
        </span>
      ) : null}
    </span>
  );
}

export interface PodiumProps {
  /** Every placing, in any order; ties share a place. */
  placings: readonly Placing[];
  /** Medals and the podium appear only on a final result. */
  final: boolean;
  /** The words for a result that is not final. */
  provisionalNote?: ReactNode;
  /** Throw powder over 1st place as the podium lands. Default true. */
  celebrate?: boolean;
  powderTone?: PowderTone;
  /** False: the finished podium, nothing moves (a page showing a past result). */
  play?: boolean;
  /** Change it to play again. */
  replayKey?: string | number;
  /** Names the list ("Coed AA final placings"). */
  label: string;
  /** The medals' ribbon: the event's or the club's colour. */
  ribbon?: string | null;
  className?: string;
}

/** The podium's beats, ms: steps rise 3rd, 2nd, 1st; the medals land; the powder. */
export const PODIUM_TIMING = {
  steps: { 3: 0, 2: 120, 1: 240 } as Record<1 | 2 | 3, number>,
  medal: 520,
  powder: 640,
} as const;

/**
 * Places at the end of an event: gold in the middle, silver to its left,
 * bronze to its right, each on its step, then every place below as a quiet
 * row (4th, T-5th ...). Screen readers get one list in place order. The
 * steps rise once (Rise), the medals land on them and, if asked, one powder
 * burst blooms over 1st and dissipates. Not final: no podium and no medal,
 * just the rows in their current order and the note. Reduced motion: the
 * finished podium with a still cloud.
 */
export function Podium({
  placings,
  final,
  provisionalNote = "Places are not final yet.",
  celebrate = true,
  powderTone = "salt",
  play = true,
  replayKey,
  label,
  ribbon,
  className,
}: PodiumProps) {
  const { podium, rows } = arrangePlacings(placings, final);
  return (
    <section
      aria-label={label}
      className={cx(
        "td-podium",
        !final && "td-podium--provisional",
        !play && "td-podium--still",
        className,
      )}
      key={replayKey}
    >
      {podium.length > 0 ? (
        <ol className="td-podium__steps">
          {[...podium]
            .sort((a, b) => a.place - b.place)
            .map((row) => {
              const step = Math.min(3, row.place) as 1 | 2 | 3;
              return (
                <li
                  className={cx(
                    "td-podium__step",
                    `td-podium__step--${step}`,
                    row.yours && "td-podium__step--yours",
                  )}
                  key={`${row.place}-${row.name}`}
                  style={
                    {
                      "--td-podium-delay": `${PODIUM_TIMING.steps[step]}ms`,
                    } as CSSProperties
                  }
                >
                  {celebrate && step === 1 ? (
                    <PowderBurst
                      className="td-podium__powder"
                      delayMs={PODIUM_TIMING.powder}
                      replayKey={replayKey}
                      size={360}
                      still={!play}
                      tone={powderTone}
                    />
                  ) : null}
                  <PlaceMedal
                    arrive={play}
                    className="td-podium__medal"
                    final
                    place={row.place}
                    ribbon={ribbon}
                    size={step === 1 ? "lg" : "md"}
                    tied={row.tied}
                  />
                  <span className="td-podium__name">{row.name}</span>
                  {row.detail ? (
                    <span className="td-podium__detail">{row.detail}</span>
                  ) : null}
                  <span aria-hidden className="td-podium__block">
                    {ordinal(row.place)}
                  </span>
                </li>
              );
            })}
        </ol>
      ) : null}
      {!final ? <p className="td-podium__note">{provisionalNote}</p> : null}
      {rows.length > 0 ? (
        <ol className="td-podium__rows" start={rows[0]!.place}>
          {rows.map((row) => (
            <li
              className={cx(
                "td-podium__row",
                row.yours && "td-podium__row--yours",
              )}
              key={`${row.place}-${row.name}`}
            >
              <PlaceMedal
                final={final}
                place={row.place}
                size="sm"
                tied={row.tied}
              />
              <span className="td-podium__row-name">{row.name}</span>
              {row.detail ? (
                <span className="td-podium__row-detail">{row.detail}</span>
              ) : null}
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  );
}
