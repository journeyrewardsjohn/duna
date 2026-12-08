/**
 * Professional main-draw experience as rating evidence.
 *
 * Reaching the main draw of a professional event (an elite or pro event, past
 * its qualifier) is evidence of level on its own: each distinct main-draw
 * event a player appears in adds a small, one-time step up, capped in total.
 * It is evidence, not a floor: it moves the number once, and results move it
 * from there in either direction. Playing only in qualifiers (most are open)
 * adds nothing; those matches still count as results.
 *
 * Tuned on the walk-forward backtest over the production replica (see
 * `docs/product/duna-rating.md`).
 */
import { displayFromMu, type RatingState } from "./index";
import { isQualifierRound, type CompetitionLevel } from "./levels";

export interface MainDrawConfig {
  /** Display points added for each distinct main-draw event. */
  readonly perEvent: number;
  /** The most main-draw experience can add in all. */
  readonly cap: number;
}

export const defaultMainDrawConfig: MainDrawConfig = {
  perEvent: 0.05,
  cap: 0.3,
};

/** Where in an event a result was played, as far as the source says. */
export type DrawRound = "main" | "qualifier" | "unlabelled";

/**
 * The draw a labelled round belongs to: Q1, CQ, LL and "Qualification" are
 * the qualifier; any other label (W1, C2, pools, semis, "Main Draw") is the
 * main draw; no label at all is unknown.
 */
export function drawRoundOf(roundLabel: string | null | undefined): DrawRound {
  const label = (roundLabel ?? "").trim();
  if (!label) return "unlabelled";
  return isQualifierRound(label) ? "qualifier" : "main";
}

/** An imported result at a professional event, for main-draw tracking. */
export interface ProEventResult {
  /** The same key for every result of one event (name and year). */
  readonly eventKey: string;
  /** The level of the event itself, before any qualifier demotion. */
  readonly eventLevel: CompetitionLevel;
  readonly round: DrawRound;
}

/** Tour and gender words that sources add to an event's host city. */
const EVENT_NOISE =
  /\b(bpt|elite ?16|elite|fivb|avp|beach|volleyball|pro|tour|men|women|mens|womens|s|heritage|(?:19|20)\d{2})\b/g;

/**
 * One key for every result of one event, whichever source named it: the
 * host city (or event name) without tour and gender words, and the year.
 * "BPT Elite16 Gstaad - Men's" and bvbinfo's "Gstaad" in 2025 are the same.
 */
export function proEventKeyFor(title: string, occurredAt: Date): string {
  const name = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(EVENT_NOISE, " ")
    .replace(/\s+/g, " ")
    .trim();
  return `${name}:${occurredAt.getUTCFullYear()}`;
}

const DAY_MS = 86_400_000;

/**
 * Decides, in time order, which results were played in a professional main
 * draw. A labelled round says so directly. Where the source does not label
 * rounds, a team's match on its third day at the event is in the main draw:
 * a qualifier is over within two days, so a team still playing on a third
 * day has qualified (or entered the main draw directly). Only earlier days
 * count, because the order of matches within a day is not recorded.
 */
export function createMainDrawTracker() {
  const daysByTeam = new Map<string, Set<number>>();
  return {
    isMainDraw(input: {
      readonly event: ProEventResult | undefined;
      readonly occurredAt: Date;
      readonly teamA: readonly [string, string];
      readonly teamB: readonly [string, string];
    }): boolean {
      const { event } = input;
      if (!event) return false;
      if (event.eventLevel !== "elite" && event.eventLevel !== "pro") {
        return false;
      }
      if (event.round === "qualifier") return false;
      if (event.round === "main") return true;
      const day = Math.floor(input.occurredAt.getTime() / DAY_MS);
      let earlierDays = 0;
      for (const team of [input.teamA, input.teamB]) {
        const key = `${event.eventKey}|${[...team].sort().join("+")}`;
        const days = daysByTeam.get(key) ?? new Set<number>();
        earlierDays = Math.max(
          earlierDays,
          [...days].filter((seen) => seen < day).length,
        );
        days.add(day);
        daysByTeam.set(key, days);
      }
      return earlierDays >= 2;
    },
  };
}

/**
 * A player's first appearance in the main draw of one event: a one-time
 * step up, until the cap is reached. Returns the state and the running total
 * awarded so far.
 */
export function applyMainDrawAppearance(input: {
  readonly state: RatingState;
  readonly awarded: number;
  readonly config?: MainDrawConfig;
}): { readonly state: RatingState; readonly awarded: number } {
  const config = input.config ?? defaultMainDrawConfig;
  const step = Math.min(config.perEvent, config.cap - input.awarded);
  if (step <= 0) return { state: input.state, awarded: input.awarded };
  const mu = Math.round((input.state.mu + step * 400) * 1e5) / 1e5;
  return {
    state: { ...input.state, mu, display: displayFromMu(mu) },
    awarded: Math.round((input.awarded + step) * 1e6) / 1e6,
  };
}
