/**
 * When an imported professional result may become a canonical match without
 * a person (pure, no database). The rule is narrow on purpose: every seat is
 * a linked identity, the result is complete and plausible, it has already
 * happened, and no copy of it has been admitted from any source.
 */
import { performanceEvidenceFromSetScores } from "@duna/rating";
import { scoreKey } from "./normalize";

/** Sources whose results are professional competition records. */
export const AUTO_APPROVE_SOURCES = [
  "fivb-12ndr",
  "avp-tournaments",
  "avp-league",
  "bvbinfo",
] as const;

/** Prefix on exclusion_reason that keeps a ready match with a person. */
export const AUTO_APPROVAL_HOLD_PREFIX = "Held for review:";

/** Most matches one automatic run may admit. */
export const AUTO_APPROVE_RUN_CAP = 400;

export type AutoApprovalBlocker =
  | "source-not-automated"
  | "not-ready"
  | "held-for-review"
  | "duplicate-flagged"
  | "copy-already-approved"
  | "seat-unlinked"
  | "link-changed"
  | "same-person-twice"
  | "no-winner"
  | "invalid-sets"
  | "no-date"
  | "future-date"
  | "already-rated";

export interface AutoApprovalParticipant {
  readonly externalPersonId: string;
  readonly name: string;
  readonly side: "A" | "B";
  readonly personId?: string;
}

export interface AutoApprovalCandidate {
  readonly id: string;
  readonly sourceSlug: string;
  readonly importState: string;
  readonly exclusionReason?: string | null;
  readonly possibleDuplicateOfId?: string | null;
  readonly playedAt?: Date | null;
  readonly sets: readonly { readonly a: number; readonly b: number }[];
  readonly winnerSide?: string | null;
  readonly participants: readonly AutoApprovalParticipant[];
}

export interface SeatLink {
  readonly personId: string;
  /** How the link was made: "human" for an administrator, else automatic. */
  readonly origin: "human" | "automatic";
}

export interface AutoApprovalContext {
  readonly now: Date;
  /** The current link for a seat in this match's source. */
  readonly linkFor: (externalPersonId: string) => SeatLink | undefined;
  /** Result keys of every match already admitted, from any source. */
  readonly admittedResultKeys: ReadonlySet<string>;
}

export interface AutoApprovalEvidence {
  readonly rule: "all-seats-linked";
  readonly seats: readonly {
    readonly externalPersonId: string;
    readonly name: string;
    readonly side: "A" | "B";
    readonly personId: string;
    readonly origin: "human" | "automatic";
  }[];
  readonly sets: string;
  readonly winnerSide: "A" | "B";
  readonly playedOn: string;
  readonly resultKey: string;
}

export type AutoApprovalVerdict =
  | { readonly approve: true; readonly evidence: AutoApprovalEvidence }
  | {
      readonly approve: false;
      readonly blockers: readonly AutoApprovalBlocker[];
      /** Seats that still need a person, for the review queue. */
      readonly unlinkedSeats: readonly AutoApprovalParticipant[];
    };

/**
 * Plausible beach volleyball sets: one to three, whole points, no ties, a
 * set winner on at least 15 points, a majority for the declared winner, and
 * not a forfeit (every set to nil).
 */
export function validBeachSets(
  sets: readonly { readonly a: number; readonly b: number }[],
  winnerSide: string | null | undefined,
): boolean {
  if (winnerSide !== "A" && winnerSide !== "B") return false;
  if (sets.length < 1 || sets.length > 3) return false;
  let wonA = 0;
  let wonB = 0;
  for (const set of sets) {
    if (
      !Number.isInteger(set.a) ||
      !Number.isInteger(set.b) ||
      set.a < 0 ||
      set.b < 0 ||
      set.a > 60 ||
      set.b > 60 ||
      set.a === set.b ||
      Math.max(set.a, set.b) < 15
    ) {
      return false;
    }
    if (set.a > set.b) wonA += 1;
    else wonB += 1;
  }
  if (sets.every((set) => Math.min(set.a, set.b) === 0)) return false;
  if (wonA === wonB) return false;
  if ((wonA > wonB ? "A" : "B") !== winnerSide) return false;
  try {
    const evidence = performanceEvidenceFromSetScores(sets);
    return (evidence.actualTeamA > 0.5 ? "A" : "B") === winnerSide;
  } catch {
    return false;
  }
}

/**
 * The same result read from any source: day, the two pairs (either order)
 * and the set scores (either side).
 */
export function resultKey(input: {
  readonly playedOn: string;
  readonly sideA: readonly string[];
  readonly sideB: readonly string[];
  readonly sets: readonly { readonly a: number; readonly b: number }[];
}): string {
  const pairs = [
    [...input.sideA].sort().join("+"),
    [...input.sideB].sort().join("+"),
  ].sort();
  return `${input.playedOn}|${pairs.join("|")}|${scoreKey(input.sets)}`;
}

export function autoApprovalVerdict(
  match: AutoApprovalCandidate,
  context: AutoApprovalContext,
): AutoApprovalVerdict {
  const blockers: AutoApprovalBlocker[] = [];
  const unlinkedSeats: AutoApprovalParticipant[] = [];
  if (!(AUTO_APPROVE_SOURCES as readonly string[]).includes(match.sourceSlug)) {
    blockers.push("source-not-automated");
  }
  if (match.importState !== "ready") blockers.push("not-ready");
  if (match.exclusionReason?.startsWith(AUTO_APPROVAL_HOLD_PREFIX)) {
    blockers.push("held-for-review");
  }
  if (match.possibleDuplicateOfId || match.importState === "duplicate") {
    blockers.push("duplicate-flagged");
  }
  const seats: AutoApprovalEvidence["seats"][number][] = [];
  for (const participant of match.participants) {
    const link = context.linkFor(participant.externalPersonId);
    if (!link) {
      unlinkedSeats.push(participant);
      continue;
    }
    if (participant.personId && participant.personId !== link.personId) {
      if (!blockers.includes("link-changed")) blockers.push("link-changed");
      continue;
    }
    seats.push({
      externalPersonId: participant.externalPersonId,
      name: participant.name,
      side: participant.side,
      personId: link.personId,
      origin: link.origin,
    });
  }
  if (unlinkedSeats.length > 0) blockers.push("seat-unlinked");
  const sideA = seats.filter((seat) => seat.side === "A");
  const sideB = seats.filter((seat) => seat.side === "B");
  if (
    match.participants.length !== 4 ||
    (unlinkedSeats.length === 0 &&
      !blockers.includes("link-changed") &&
      (sideA.length !== 2 ||
        sideB.length !== 2 ||
        new Set(seats.map((seat) => seat.personId)).size !== 4))
  ) {
    blockers.push("same-person-twice");
  }
  if (match.winnerSide !== "A" && match.winnerSide !== "B") {
    blockers.push("no-winner");
  } else if (!validBeachSets(match.sets, match.winnerSide)) {
    blockers.push("invalid-sets");
  }
  if (!match.playedAt || Number.isNaN(match.playedAt.getTime())) {
    blockers.push("no-date");
  } else if (match.playedAt.getTime() > context.now.getTime()) {
    blockers.push("future-date");
  }
  const playedOn = match.playedAt?.toISOString().slice(0, 10) ?? "";
  const key = resultKey({
    playedOn,
    sideA: sideA.map((seat) => seat.personId),
    sideB: sideB.map((seat) => seat.personId),
    sets: match.sets,
  });
  if (blockers.length === 0 && context.admittedResultKeys.has(key)) {
    blockers.push("copy-already-approved");
  }
  if (blockers.length > 0) {
    return { approve: false, blockers, unlinkedSeats };
  }
  return {
    approve: true,
    evidence: {
      rule: "all-seats-linked",
      seats,
      sets: match.sets.map((set) => `${set.a}-${set.b}`).join(", "),
      winnerSide: match.winnerSide as "A" | "B",
      playedOn,
      resultKey: key,
    },
  };
}

/** A one-line, readable audit reason with the evidence attached. */
export function autoApprovalReason(evidence: AutoApprovalEvidence): string {
  const human = evidence.seats.filter((seat) => seat.origin === "human").length;
  return (
    `Auto-approved: all four seats linked (${human} by a person, ${4 - human} automatically), ` +
    `winner side ${evidence.winnerSide}, sets ${evidence.sets}, played ${evidence.playedOn}, ` +
    `no admitted copy. Evidence: ${JSON.stringify(evidence)}`
  );
}

/** Words for the review queue. */
export const blockerLabels: Readonly<Record<AutoApprovalBlocker, string>> = {
  "source-not-automated": "Source is reviewed by a person",
  "not-ready": "Not ready",
  "held-for-review": "Held after an undo",
  "duplicate-flagged": "Flagged as a duplicate",
  "copy-already-approved": "Another source's copy is already in",
  "seat-unlinked": "A seat is not linked",
  "link-changed": "A seat's link changed since import",
  "same-person-twice": "The same person appears twice",
  "no-winner": "No winner",
  "invalid-sets": "Set scores do not add up",
  "no-date": "No match date",
  "already-rated":
    "The same result is already rated (another source or an earlier entry)",
  "future-date": "Dated in the future",
};

/**
 * References an undo may clear, with how many rows it accepts: the one
 * import record being reverted, and the rating events the undo deletes
 * before ratings replay.
 */
export const UNDO_OWNED_REFERENCES: ReadonlyMap<string, number> = new Map([
  ["imported_matches.canonical_match_id", 1],
  ["rating_events.match_id", Number.POSITIVE_INFINITY],
]);

/** The references that stop an undo: anything a person or feature added. */
export function undoBlockers(
  references: readonly {
    readonly table: string;
    readonly column: string;
    readonly rows: number;
  }[],
): readonly string[] {
  return references
    .filter((reference) => {
      const key = `${reference.table.replace(/^public\./, "").replaceAll('"', "")}.${reference.column.replaceAll('"', "")}`;
      return reference.rows > (UNDO_OWNED_REFERENCES.get(key) ?? 0);
    })
    .map((reference) => reference.table.replace(/^public\./, ""));
}
