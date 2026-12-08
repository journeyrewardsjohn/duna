/**
 * The words of the club's event controls: what a correction changes, what
 * blocks finishing, the placings a confirmation fixes, who is owed prize
 * money and who may enter. Pure: every list here is a server answer put
 * into plain words, and nothing is worked out again on the phone
 * (docs/product/duna-live.md, "For the surfaces").
 */
import { formatMoney } from "../../../shared/money-format";
import { clock, sideName, versus } from "../desk-model";
import type {
  ConfirmAnswer,
  ConfirmPreview,
  CorrectionAnswer,
  CorrectionChoice,
  CorrectionLog,
  CorrectionPreview,
  EntryAccess,
  FinishAnswer,
  FinishPreview,
  LiveMatchCard,
  LiveResultInput,
  PrizesAnswer,
  ReopenAnswer,
  SnapshotDivision,
} from "./event-types";

/** Every fixed sentence of the event controls, so one test can read them all. */
export const COPY = {
  section: "Event",
  preview: "Preview: nothing is sent.",
  moved: "The event moved since you reviewed this. Review it again.",
  rows: {
    correct: {
      title: "Correct a result",
      text: "Fix the score or the winner of a match already decided.",
    },
    corrections: {
      title: "Corrections",
      text: "Every corrected result, with its reason.",
    },
    finish: {
      title: "Finish event",
      text: "Close scoring and stop court calls.",
    },
    confirm: {
      title: "Confirm results",
      text: "Lock the results and fix the final placings.",
    },
    reopen: {
      title: "Reopen results",
      text: "Unlock the results to correct a match.",
    },
    prizes: {
      title: "Prize awards",
      text: "Who is owed what, and what has been paid.",
    },
    nonMember: {
      title: "Add a non-member",
      text: "Let a named person enter a members-only event.",
    },
  },
  correct: {
    pick: "Choose the match to correct.",
    none: "No match has a result yet.",
    noneText: "A result can be corrected once a match is decided.",
    score: "Score",
    forfeit: "Forfeit",
    forfeitLabel: "Team that forfeits",
    addSet: "Add a set",
    removeSet: "Remove the last set",
    incomplete: "Enter each set to see what the correction changes.",
    checking: "Checking what this changes",
    told: "Who is told",
    toldLines: [
      "The two teams get the corrected score and your reason.",
      "Every team whose next match, court, time or standing changed is told what changed.",
      "Guardians of juniors and followers of those teams are told too.",
      "The public sees a corrected mark with the time, never the reason.",
    ],
    reasons: ["Score entered wrong", "Wrong winner recorded", "Teams swapped"],
    review: "Review and correct",
    verb: "Correct the result",
    confirmTitle: "Correct this result",
    confirmText:
      "The result changes for everyone at once. Both teams get the corrected score and your reason. The public sees a corrected mark, never the reason.",
    notReady: "Enter the result, make each choice and say why",
    choose: "Choose for each match below before correcting",
    reasonLength: "A reason needs 3 to 280 characters.",
  },
  choices: {
    replay: {
      label: "Replay",
      text: "Replay with the right teams: its result is set aside and it goes back in the queue",
    },
    stand: {
      label: "Let it stand",
      text: "Keep its teams and result; it is marked 'result corrected after play'",
    },
  },
  corrections: {
    empty: "No results have been corrected.",
    emptyText: "A corrected result is listed here with its reason.",
  },
  finish: {
    inPlay: "End or stop these matches first",
    undecided: "Never played",
    blocksConfirm: "These block confirming results later",
    needsDecision: "Need a decision",
    flagged: "Flagged by a player",
    clear: "Every match is decided. Nothing blocks finishing.",
    notLive: "Only an event that is live can be marked finished.",
    verb: "Finish the event",
    confirmTitle: "Finish the event",
    confirmText:
      "Scoring closes for everyone and no more teams are called to court. Anyone keeping score is told their turn ended.",
    leaveHint: "Confirm that the unplayed matches are left unplayed",
  },
  confirm: {
    verb: "Confirm results",
    confirmTitle: "Confirm results",
    confirmText:
      "Results lock. Every entrant with a place is told their placing once. Prize awards are recorded as owed; no money moves.",
    blocked: "These block confirming results",
    blockedHint: "Decide the matches listed above first",
    noPlacings: "No team has a final place yet.",
    notFinished: "Mark the event finished before confirming its results.",
  },
  reopen: {
    title: "Reopen results",
    text: "Results unlock for correction. The stored placings stay as history; the next confirmation writes a new version.",
    resume: "Also resume play (to score a replayed match)",
    verb: "Reopen results",
    notReady: "Say why the results are reopened",
    reasons: [
      "A result needs correcting",
      "A match is being replayed",
      "Confirmed too early",
    ],
  },
  prizes: {
    notice:
      "The club pays winners itself. Duna records who is owed what; marking an award paid moves no money.",
    notConfirmed: "Awards are recorded when results are confirmed.",
    noAwards: "No team won prize money at these results.",
    noPrize: "No prize money is set for this division.",
    refused: "Prize money is not available for this division.",
    fees: "Entry fees behind the pool",
    awards: "Awards",
    markPaid: "Mark paid",
    markNotPaid: "Mark not paid",
    how: "How was it paid?",
    howPlaceholder: "In your own words",
    hows: ["Cash at the event", "Bank transfer", "Cheque"],
    paidText:
      "This records that the club paid this award. No money moves through Duna.",
    notPaidText:
      "The award goes back to owed. The earlier paid mark stays in the record.",
    howHint: "Say how it was paid",
    flag: "Marked paid before a correction: check it",
    void: "No longer stands",
  },
  entry: {
    open: "Entry is open to everyone: there is nothing to add.",
    rules: "Who may enter",
    exceptions: "Non-members let in",
    noExceptions: "Nobody has been let in from the desk.",
    find: "Find the person",
    findPlaceholder: "Name",
    findHint: "Type at least 2 letters of a name.",
    noMatch: "Nobody at your club matches that name.",
    verb: "Let them enter",
    text: "They can enter this event without a membership. A team already in stays in if you take this back.",
    takeBack: "Take back",
    takeBackText:
      "They can no longer enter this event without a membership. A team already in stays in.",
    notReady: "Say why",
    reasons: ["Guest of a member", "Trial visit", "Club invitation"],
    backReasons: ["Let in by mistake", "No longer playing", "Joined the club"],
  },
  states: {
    offline:
      "No connection. Nothing was changed. Try again when you have signal.",
    failed: "This could not be loaded.",
    deniedWho: "a director at your club",
  },
} as const;

// --- Small words ------------------------------------------------------------

export function ordinal(value: number): string {
  const tens = value % 100;
  if (tens >= 11 && tens <= 13) return `${value}th`;
  const suffix = ["th", "st", "nd", "rd"][value % 10] ?? "th";
  return `${value}${suffix}`;
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** "Dec 1, 10:32 AM" in the event's time zone. */
export function dayClock(iso: string, timezone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: timezone,
  }).format(new Date(iso));
}

interface ScoreLike {
  readonly sets: readonly (readonly [number, number])[];
  readonly forfeit?: boolean | undefined;
}

/** "21-18, 21-19", or "Forfeit". */
export function scoreWords(score: ScoreLike | undefined): string {
  if (!score) return "No score";
  if (score.forfeit || score.sets.length === 0) return "Forfeit";
  return score.sets.map(([a, b]) => `${a}-${b}`).join(", ");
}

const pair = (teams: {
  readonly teamA?: { readonly name: string } | undefined;
  readonly teamB?: { readonly name: string } | undefined;
}) =>
  `${teams.teamA?.name ?? "a team to be decided"} v ${teams.teamB?.name ?? "a team to be decided"}`;

/** "Open Semi-final 1: Ortega / Lim v Haas / Brandt". */
export function matchLine(match: LiveMatchCard): string {
  return `${match.divisionName} ${match.label}: ${versus(match)}`;
}

// --- The match picker ---------------------------------------------------------

export interface DecidedRow {
  readonly match: LiveMatchCard;
  /** "Semi-final 1 · Ortega / Lim v Haas / Brandt · 21-18, 21-19". */
  readonly line: string;
  /** "Corrected 10:32 AM". */
  readonly corrected?: string;
}

/** The event's decided matches (forfeits too), by division, latest first. */
export function decidedGroups(
  divisions: readonly SnapshotDivision[],
  timezone: string,
): {
  readonly id: string;
  readonly name: string;
  readonly rows: DecidedRow[];
}[] {
  return divisions
    .map((division) => ({
      id: division.id,
      name: division.name,
      rows: division.matches
        .filter((match) => match.state === "decided" && !match.heat)
        .sort((a, b) =>
          (b.completedAt ?? "").localeCompare(a.completedAt ?? ""),
        )
        .map((match) => ({
          match,
          line: [match.label, versus(match), scoreWords(match.score)].join(
            " · ",
          ),
          ...(match.corrected
            ? { corrected: `Corrected ${clock(match.corrected.at, timezone)}` }
            : {}),
        })),
    }))
    .filter((division) => division.rows.length > 0);
}

// --- The result a person types ----------------------------------------------

export type ResultDraft =
  | {
      readonly kind: "score";
      readonly sets: readonly (readonly [string, string])[];
    }
  | { readonly kind: "forfeit"; readonly teamId: string | null };

/** The draft as `liveResultInputSchema` takes it, or null while incomplete. */
export function parseResult(draft: ResultDraft): LiveResultInput | null {
  if (draft.kind === "forfeit")
    return draft.teamId
      ? { kind: "forfeit", forfeitTeamId: draft.teamId }
      : null;
  if (draft.sets.length < 1 || draft.sets.length > 5) return null;
  const sets: [number, number][] = [];
  for (const [a, b] of draft.sets) {
    if (!/^\d{1,2}$/.test(a) || !/^\d{1,2}$/.test(b)) return null;
    const left = Number(a);
    const right = Number(b);
    if (left === right) return null;
    sets.push([left, right]);
  }
  return { kind: "score", sets };
}

export function draftFromMatch(match: LiveMatchCard): ResultDraft {
  const score = match.score;
  if (score?.forfeit) {
    const teams = [match.sideA.team?.id, match.sideB.team?.id];
    return {
      kind: "forfeit",
      teamId: teams.find((id) => id && id !== score.winnerTeamId) ?? null,
    };
  }
  return {
    kind: "score",
    sets: score?.sets.length
      ? score.sets.map(([a, b]) => [String(a), String(b)] as const)
      : [["", ""]],
  };
}

/** A reason as the server takes it: 3 to 280 characters after tidying. */
export function reasonReady(reason: string): boolean {
  const tidy = reason.replace(/\s+/g, " ").trim();
  return tidy.length >= 3 && tidy.length <= 280;
}

// --- A correction preview in words -------------------------------------------

const STANDING = {
  advances: "advances",
  out: "out",
  open: "still open",
} as const;

export interface CorrectionWords {
  readonly headline: string;
  readonly replaces: string;
  readonly winnerChanged?: string;
  readonly standings: readonly {
    readonly pool: string;
    readonly lines: readonly string[];
  }[];
  readonly downstream: readonly string[];
  readonly needsChoice: readonly {
    readonly matchId: string;
    readonly title: string;
    readonly detail: string;
  }[];
  readonly notes: readonly string[];
  /** Why it cannot be applied at all, in words. */
  readonly blocked?: string;
}

function standingLine(
  row: CorrectionPreview["standings"][number]["rows"][number],
): string {
  const parts = [
    ...(row.before.rank !== row.after.rank
      ? [`${ordinal(row.before.rank)} → ${ordinal(row.after.rank)}`]
      : []),
    ...(row.before.standing !== row.after.standing
      ? [`${STANDING[row.before.standing]} → ${STANDING[row.after.standing]}`]
      : []),
  ];
  return `${row.team.name}: ${parts.join(", ") || `stays ${ordinal(row.after.rank)}`}`;
}

const PLAYED = {
  "not-started": "Not started.",
  "in-play": "In play now.",
  played: "Already played.",
} as const;

function downstreamLine(
  entry: CorrectionPreview["downstream"][number],
  timezone: string,
): string {
  const label = entry.match.label;
  const where = [
    entry.match.court?.name,
    entry.match.scheduledAt
      ? clock(entry.match.scheduledAt, timezone)
      : undefined,
  ]
    .filter(Boolean)
    .join(", ");
  const place = entry.played === "not-started" && where ? ` (${where})` : "";
  switch (entry.change) {
    case "teams-set":
      return `${label} gets ${pair(entry.after)}${place}. ${PLAYED[entry.played]}`;
    case "teams-changed":
      return `${label} changes to ${pair(entry.after)}${place}. It was ${pair(entry.before)}. ${PLAYED[entry.played]}`;
    case "teams-cleared":
      return `${label} goes back to waiting for its teams. ${PLAYED[entry.played]}`;
    case "stands":
      return `${label} keeps its teams and result. It is marked "result corrected after play".`;
    default:
      return `${label} is played again with ${pair(entry.after)}. Its earlier result is set aside and it goes back in the queue.`;
  }
}

export function correctionWords(
  preview: CorrectionPreview,
  timezone: string,
): CorrectionWords {
  const unchanged =
    preview.standings.length === 0 &&
    preview.downstream.length === 0 &&
    preview.needsChoice.length === 0;
  return {
    headline: `${preview.winner.name} win ${preview.match.label}.`,
    replaces: `This replaces the result that stands today: ${scoreWords(preview.replaces)}. Both are kept.`,
    ...(preview.winnerChanged
      ? { winnerChanged: "The winner changes with this correction." }
      : {}),
    standings: preview.standings.map((table) => ({
      pool: table.pool,
      lines: table.rows.map(standingLine),
    })),
    downstream: preview.downstream.map((entry) =>
      downstreamLine(entry, timezone),
    ),
    needsChoice: preview.needsChoice.map((entry) => ({
      matchId: entry.match.id,
      title: `${entry.match.label}: ${versus(entry.match)}`,
      detail: `${entry.played === "played" ? "Already played" : "In play now"} with a team this correction moves. The corrected result puts ${pair(entry.expected)} there.`,
    })),
    notes: [
      ...(preview.ratingWillBeRecomputed
        ? ["Duna Rating is worked out again for this match."]
        : []),
      ...(unchanged ? ["No later match and no pool table changes."] : []),
    ],
    ...(preview.resultsConfirmed
      ? {
          blocked:
            "Results are confirmed. Reopen the results before correcting a match.",
        }
      : {}),
  };
}

export function setChoice(
  choices: readonly CorrectionChoice[],
  matchId: string,
  choice: CorrectionChoice["choice"],
): CorrectionChoice[] {
  return [
    ...choices.filter((entry) => entry.matchId !== matchId),
    { matchId, choice },
  ];
}

/**
 * The choices to keep after a preview came back: those the preview still
 * asks for or has applied. A choice for a match the correction no longer
 * touches is dropped (the server refuses one).
 */
export function reconcileChoices(
  choices: readonly CorrectionChoice[],
  preview: CorrectionPreview,
): CorrectionChoice[] {
  const live = new Set([
    ...preview.needsChoice.map((entry) => entry.match.id),
    ...preview.downstream
      .filter((entry) => entry.choice !== undefined)
      .map((entry) => entry.match.id),
  ]);
  return choices.filter((entry) => live.has(entry.matchId));
}

/** The matches a choice was made for, to show beside what is still asked. */
export function chosenMatches(
  preview: CorrectionPreview,
): { readonly matchId: string; readonly title: string }[] {
  return preview.downstream
    .filter((entry) => entry.choice !== undefined)
    .map((entry) => ({
      matchId: entry.match.id,
      title: `${entry.match.label}: ${pair(entry.before)}`,
    }));
}

export function correctionReady(
  preview: CorrectionPreview | undefined,
  reason: string,
): boolean {
  return Boolean(preview?.canApply) && reasonReady(reason);
}

interface NoticeCounts {
  readonly sent: number;
  readonly notConfigured: number;
  readonly skipped: number;
}

export function noticeWords(notices: NoticeCounts): string {
  return [
    `${plural(notices.sent, "person", "people")} told`,
    ...(notices.skipped
      ? [`${notices.skipped} not sent (blocked or no guardian)`]
      : []),
    ...(notices.notConfigured
      ? [`${notices.notConfigured} not sent: notices are not set up yet`]
      : []),
  ].join(", ");
}

export function correctionDoneWords(answer: CorrectionAnswer): string {
  return [
    `${answer.match.label} corrected to ${scoreWords(answer.match.score)}.`,
    ...(answer.replays.length
      ? [
          `${plural(answer.replays.length, "match", "matches")} will be played again.`,
        ]
      : []),
    `${noticeWords(answer.notices)}.`,
    ...(answer.ratingRecomputed ? ["Duna Rating was worked out again."] : []),
    ...(answer.predictionsResettled
      ? [`${plural(answer.predictionsResettled, "prediction")} settled again.`]
      : []),
  ].join(" ");
}

// --- The correction log -------------------------------------------------------

export interface CorrectionLogRow {
  readonly id: string;
  readonly title: string;
  /** "21-18, 21-19 → 18-21, 19-21". */
  readonly change: string;
  readonly reason: string;
  readonly details: readonly string[];
  /** "Dana Cole, Dec 1, 10:32 AM". */
  readonly by: string;
}

export function correctionLogRows(
  log: CorrectionLog,
  timezone: string,
): CorrectionLogRow[] {
  return log.corrections.map((entry) => {
    const replayed = entry.choices.filter((c) => c.choice === "replay").length;
    const stood = entry.choices.length - replayed;
    return {
      id: entry.id,
      title: entry.match
        ? `${entry.match.divisionName} ${entry.match.label} · ${versus(entry.match)}`
        : "A match no longer in the draw",
      change: `${scoreWords(entry.before)} → ${scoreWords(entry.after)}`,
      reason: entry.reason,
      details: [
        ...(replayed
          ? [`${plural(replayed, "later match", "later matches")} replayed`]
          : []),
        ...(stood
          ? [`${plural(stood, "later match", "later matches")} left to stand`]
          : []),
        `${plural(entry.teamsAffected, "team")} affected`,
        ...(entry.ratingRecomputed ? ["Duna Rating worked out again"] : []),
        ...(entry.predictionsResettled
          ? [
              `${plural(entry.predictionsResettled, "prediction")} settled again`,
            ]
          : []),
      ],
      by: [entry.correctedBy, dayClock(entry.at, timezone)]
        .filter(Boolean)
        .join(", "),
    };
  });
}

// --- Finishing ------------------------------------------------------------------

export interface FinishView {
  readonly inPlay: readonly string[];
  readonly undecided: readonly string[];
  readonly needsDecision: readonly string[];
  readonly flagged: readonly string[];
  /** A match in play, or an event that is not live: no finish button. */
  readonly blocked: boolean;
  readonly blockedWords?: string;
  /** The explicit choice finishing needs while matches were never played. */
  readonly leaveLabel?: string;
  readonly ready: boolean;
  readonly hint?: string;
}

export function finishView(
  preview: FinishPreview,
  leaveUndecided: boolean,
): FinishView {
  const playing = preview.inPlay.length > 0;
  const blocked = playing || !preview.canFinish;
  const count = preview.undecided.length;
  return {
    inPlay: preview.inPlay.map(matchLine),
    undecided: preview.undecided.map(matchLine),
    needsDecision: preview.needsDecision.map(matchLine),
    flagged: preview.flagged.map(matchLine),
    blocked,
    ...(blocked
      ? {
          blockedWords: playing
            ? `${plural(preview.inPlay.length, "match is", "matches are")} still in play. End or stop ${preview.inPlay.length === 1 ? "it" : "them"} before finishing the event.`
            : preview.phase === "live"
              ? "The event cannot be finished yet."
              : COPY.finish.notLive,
        }
      : {}),
    ...(count
      ? {
          leaveLabel: `Leave ${plural(count, "match", "matches")} unplayed: their teams get no final place`,
        }
      : {}),
    ready: !blocked && (count === 0 || leaveUndecided),
    ...(!blocked && count > 0 && !leaveUndecided
      ? { hint: COPY.finish.leaveHint }
      : {}),
  };
}

export function finishDoneWords(answer: FinishAnswer): string {
  return [
    "The event is finished. Scoring is closed.",
    ...(answer.leftUndecided
      ? [
          `${plural(answer.leftUndecided, "match was", "matches were")} left unplayed.`,
        ]
      : []),
    ...(answer.scorekeepersEnded
      ? [
          `${plural(answer.scorekeepersEnded, "scorekeeper was", "scorekeepers were")} told their turn ended.`,
        ]
      : []),
  ].join(" ");
}

// --- Confirming results ---------------------------------------------------------

export interface ConfirmView {
  readonly divisions: readonly {
    readonly id: string;
    readonly name: string;
    readonly placings: readonly {
      readonly key: string;
      readonly place: string;
      /** The place as a number, for the place chip. */
      readonly placeNumber: number;
      readonly shared: boolean;
      readonly team: string;
    }[];
    readonly unplaced?: string;
  }[];
  readonly needsDecision: readonly string[];
  readonly flagged: readonly string[];
  readonly ready: boolean;
  readonly hint?: string;
}

export function confirmView(preview: ConfirmPreview): ConfirmView {
  const blocks = preview.needsDecision.length + preview.flagged.length > 0;
  return {
    divisions: preview.divisions.map((division) => ({
      id: division.id,
      name: division.name,
      placings: division.placings.map((placing) => ({
        key: `${placing.place}:${placing.team.id}`,
        place: ordinal(placing.place),
        placeNumber: placing.place,
        shared: placing.tied,
        team: placing.team.name,
      })),
      ...(division.unplaced
        ? {
            unplaced: `${plural(division.unplaced, "team has", "teams have")} no final place: a match of theirs was never played.`,
          }
        : {}),
    })),
    needsDecision: preview.needsDecision.map(matchLine),
    flagged: preview.flagged.map(matchLine),
    ready: preview.canConfirm,
    ...(preview.canConfirm
      ? {}
      : {
          hint: blocks
            ? COPY.confirm.blockedHint
            : preview.phase === "finished"
              ? "Results cannot be confirmed yet."
              : COPY.confirm.notFinished,
        }),
  };
}

export function confirmDoneWords(answer: ConfirmAnswer): string {
  return [
    `Results are confirmed. ${plural(answer.teamsPlaced, "team")} placed.`,
    answer.prizeAwards
      ? `${plural(answer.prizeAwards, "prize award")} recorded as owed. No money moved.`
      : "No prize awards were recorded.",
    ...(answer.prizeAwardsToReview
      ? [
          `${plural(answer.prizeAwardsToReview, "award")} marked paid ${answer.prizeAwardsToReview === 1 ? "needs" : "need"} a look.`,
        ]
      : []),
    `${noticeWords(answer.notices)}.`,
  ].join(" ");
}

export function reopenDoneWords(answer: ReopenAnswer): string {
  return answer.phase === "live"
    ? "Results are reopened and play has resumed. Scoring and court calls work again."
    : "Results are reopened for correction. Confirm them again when they are right.";
}

// --- Prize money -----------------------------------------------------------------

export interface AwardRow {
  readonly id: string;
  readonly team: string;
  readonly place: string;
  /** The place as a number, for the medal (awards exist on final results). */
  readonly placeNumber: number;
  readonly amount: string;
  /** "Mara Lewis $250.00". */
  readonly split: readonly string[];
  readonly status: "owed" | "paid" | "void";
  readonly statusText: string;
  /** "By Dana Cole, Dec 1, 4:10 PM. Cash at the event." */
  readonly paidLine?: string;
  readonly flag?: string;
  readonly action?: "mark-paid" | "mark-not-paid";
}

export interface PrizeDivisionView {
  readonly id: string;
  readonly name: string;
  /** Not allowed (a junior division): the server's words and nothing else. */
  readonly refusal?: string;
  readonly pool?: string;
  readonly poolNote?: string;
  readonly table: readonly {
    readonly places: string;
    readonly amount: string;
  }[];
  /** Present only when the answer carried `fees`. */
  readonly fees?: readonly { readonly label: string; readonly value: string }[];
  /** Empty when the answer carried no `awards`. */
  readonly awards: readonly AwardRow[];
}

export interface PrizeView {
  readonly notice: string;
  readonly payoutNote?: string;
  readonly total?: string;
  readonly divisions: readonly PrizeDivisionView[];
  /** The answer carried `awards` (payments:read). */
  readonly showsAwards: boolean;
  readonly awardsNote?: string;
}

const places = (from: number, to: number) =>
  from === to ? ordinal(from) : `${ordinal(from)} to ${ordinal(to)}`;

function awardRow(
  award: NonNullable<PrizesAnswer["awards"]>[number],
  timezone: string,
  canMarkPaid: boolean,
): AwardRow {
  const status =
    award.status === "marked_paid"
      ? "paid"
      : award.status === "void"
        ? "void"
        : "owed";
  const paid = award.markedPaid;
  return {
    id: award.id,
    team: award.team.name,
    place: ordinal(award.place),
    placeNumber: award.place,
    amount: formatMoney(award.amountMinor, award.currency),
    split: award.split.map(
      (part) => `${part.name} ${formatMoney(part.amountMinor, award.currency)}`,
    ),
    status,
    statusText:
      status === "paid"
        ? "Marked paid"
        : status === "void"
          ? COPY.prizes.void
          : "Owed",
    ...(status === "paid" && paid
      ? {
          paidLine: [
            `${paid.by ? `By ${paid.by}, ` : ""}${dayClock(paid.at, timezone)}.`,
            ...(paid.how ? [`${paid.how.replace(/[.\s]+$/, "")}.`] : []),
          ].join(" "),
        }
      : {}),
    ...(award.paidBeforeCorrection ? { flag: COPY.prizes.flag } : {}),
    ...(canMarkPaid && status !== "void"
      ? { action: status === "paid" ? "mark-not-paid" : "mark-paid" }
      : {}),
  };
}

export function prizeView(
  answer: PrizesAnswer,
  timezone: string,
  canMarkPaid: boolean,
): PrizeView {
  const awards = answer.awards;
  const divisions = answer.divisions.map((division): PrizeDivisionView => {
    if (!division.allowed)
      return {
        id: division.divisionId,
        name: division.name,
        refusal: division.refusal ?? COPY.prizes.refused,
        table: [],
        awards: [],
      };
    const none = division.mode === "none";
    const share =
      division.mode === "percent_of_fees" && division.poolShareBps
        ? `${division.poolShareBps / 100}% of entry fees`
        : undefined;
    const basis =
      division.basis === "projected"
        ? `Projected at ${plural(division.entries ?? 0, "entry", "entries")}`
        : division.basis === "fixed"
          ? "Fixed"
          : undefined;
    const fees = division.fees;
    return {
      id: division.divisionId,
      name: division.name,
      ...(none
        ? { poolNote: COPY.prizes.noPrize }
        : {
            pool: formatMoney(division.poolMinor, division.currency),
            ...(share || basis
              ? { poolNote: [share, basis].filter(Boolean).join(". ") }
              : {}),
          }),
      table: none
        ? []
        : division.table.map((row) => ({
            places: places(row.from, row.to),
            amount: formatMoney(row.amountMinor, division.currency),
          })),
      ...(fees && !none
        ? {
            fees: [
              { label: "Entries counted", value: String(fees.entries) },
              {
                label: "Entry fees collected",
                value: formatMoney(fees.collectedMinor, division.currency),
              },
              {
                label: "Refunded",
                value: formatMoney(fees.refundedMinor, division.currency),
              },
              {
                label: "Counted for the pool",
                value: formatMoney(fees.basisMinor, division.currency),
              },
            ],
          }
        : {}),
      awards: (awards ?? [])
        .filter((award) => award.divisionId === division.divisionId)
        .sort(
          (a, b) =>
            Number(a.status === "void") - Number(b.status === "void") ||
            a.place - b.place,
        )
        .map((award) => awardRow(award, timezone, canMarkPaid)),
    };
  });
  return {
    notice: COPY.prizes.notice,
    ...(answer.payout.note ? { payoutNote: answer.payout.note } : {}),
    ...(answer.total
      ? {
          total: `${formatMoney(answer.total.poolMinor, answer.total.currency)}${answer.total.projected ? " projected" : ""}`,
        }
      : {}),
    divisions,
    showsAwards: awards !== undefined,
    ...(awards === undefined
      ? {}
      : !answer.resultsConfirmed
        ? { awardsNote: COPY.prizes.notConfirmed }
        : awards.length === 0
          ? { awardsNote: COPY.prizes.noAwards }
          : {}),
  };
}

// --- Members-only entry -----------------------------------------------------------

interface RuleLike {
  readonly access: "everyone" | "members_only";
  readonly memberships: readonly string[];
  readonly teamRule: "every_player" | "captain_only";
}

/** "Open: members only (Club membership, Founders), every player". */
export function entryRuleLine(name: string, rule: RuleLike): string {
  if (rule.access === "everyone") return `${name}: everyone`;
  const which = rule.memberships.length
    ? rule.memberships.join(", ")
    : "any membership";
  return `${name}: members only (${which}), ${rule.teamRule === "every_player" ? "every player" : "the captain only"}`;
}

export interface EntryView {
  readonly lines: readonly string[];
  /** Every rule is `everyone`. */
  readonly openToAll: boolean;
  readonly exceptions: readonly {
    readonly personId: string;
    readonly name: string;
    /** "Guest of a member. Dec 1, 9:02 AM". */
    readonly detail: string;
  }[];
}

export function entryView(access: EntryAccess, timezone: string): EntryView {
  return {
    lines: [
      entryRuleLine("Whole event", access.event),
      ...access.divisions.map((division) =>
        entryRuleLine(division.name, division),
      ),
    ],
    openToAll:
      access.event.access === "everyone" &&
      access.divisions.every((division) => division.access === "everyone"),
    exceptions: access.exceptions.map((entry) => ({
      personId: entry.personId,
      name: entry.name,
      detail: `${entry.reason.replace(/[.\s]+$/, "")}. ${dayClock(entry.at, timezone)}`,
    })),
  };
}

export interface PersonChoice {
  readonly id: string;
  readonly name: string;
}

/** People whose name holds every word typed, without those already let in. */
export function filterPeople(
  people: readonly PersonChoice[],
  query: string,
  excluded: ReadonlySet<string>,
  limit = 8,
): PersonChoice[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.join("").length < 2) return [];
  return people
    .filter((person) => {
      if (excluded.has(person.id)) return false;
      const name = person.name.toLowerCase();
      return words.every((word) => name.includes(word));
    })
    .slice(0, limit);
}

/** The side names of a match for the editor's inputs. */
export function sideNames(match: LiveMatchCard): {
  readonly a: string;
  readonly b: string;
} {
  return { a: sideName(match.sideA), b: sideName(match.sideB) };
}
