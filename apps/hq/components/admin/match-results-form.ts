/**
 * Pure rules for the Super Admin "Match results" tool: the form's text
 * boxes become the API's change, and what the confirm step says is derived
 * from the same values, so the preview, the confirm and the save never
 * disagree about what is being changed.
 */

export interface SetScore {
  readonly a: number;
  readonly b: number;
}

export interface ScoreDraft {
  readonly a: string;
  readonly b: string;
}

export type MatchChange =
  | {
      readonly kind: "edit";
      readonly sets: readonly SetScore[];
      readonly winner?: "A" | "B";
    }
  | { readonly kind: "void" };

export const minSets = 1;
export const maxSets = 5;
export const minReasonLength = 8;
export const maxReasonLength = 1_000;

export function draftFromSets(sets: readonly SetScore[]): ScoreDraft[] {
  return sets.length > 0
    ? sets.map((set) => ({ a: String(set.a), b: String(set.b) }))
    : [{ a: "", b: "" }];
}

function wholePoints(value: string): number | undefined {
  const text = value.trim();
  if (!/^\d{1,2}$/.test(text)) return undefined;
  return Number.parseInt(text, 10);
}

/** Team A's points first, set by set; undefined while any box is not 0-99. */
export function setsFromDraft(
  draft: readonly ScoreDraft[],
): SetScore[] | undefined {
  if (draft.length < minSets || draft.length > maxSets) return undefined;
  const sets: SetScore[] = [];
  for (const row of draft) {
    const a = wholePoints(row.a);
    const b = wholePoints(row.b);
    if (a === undefined || b === undefined) return undefined;
    sets.push({ a, b });
  }
  return sets;
}

/** The change the form describes, or undefined until it is complete. */
export function changeFromForm(input: {
  readonly mode: "edit" | "void";
  readonly draft: readonly ScoreDraft[];
}): MatchChange | undefined {
  if (input.mode === "void") return { kind: "void" };
  const sets = setsFromDraft(input.draft);
  return sets ? { kind: "edit", sets } : undefined;
}

/** One value that changes whenever anything a preview depends on changes. */
export function changeSignature(
  matchId: string,
  change: MatchChange | undefined,
): string | undefined {
  return change ? JSON.stringify([matchId, change]) : undefined;
}

export function reasonProblem(reason: string): string | undefined {
  const length = reason.trim().length;
  if (length < minReasonLength) {
    return `Say why in at least ${minReasonLength} characters.`;
  }
  return length > maxReasonLength
    ? `Keep the reason under ${maxReasonLength} characters.`
    : undefined;
}

export function scoreLine(sets: readonly SetScore[] | null): string {
  return sets && sets.length > 0
    ? sets.map((set) => `${set.a}–${set.b}`).join(", ")
    : "No score";
}

/** A Duna Rating always shows two decimals. */
export function ratingText(value: number | null): string {
  return value === null ? "Unrated" : value.toFixed(2);
}

/** "+0.12", "−0.08", "0.00"; nothing when either side is unrated. */
export function ratingChangeText(
  current: number | null,
  projected: number | null,
): string | undefined {
  if (current === null || projected === null) return undefined;
  const change = Math.round((projected - current) * 100) / 100;
  if (change === 0) return "0.00";
  return `${change > 0 ? "+" : "−"}${Math.abs(change).toFixed(2)}`;
}

export function playersText(count: number): string {
  return `${count} ${count === 1 ? "player" : "players"}`;
}

/** What the confirm step says will change and who will be told. */
export function confirmWords(input: {
  readonly change: MatchChange;
  readonly before: readonly SetScore[];
  readonly participantCount: number;
  readonly notify: boolean;
}): {
  readonly title: string;
  readonly description: string;
  readonly affected: string;
  readonly verb: string;
} {
  const who = playersText(input.participantCount);
  const affected = input.notify
    ? `${who} in this match will be told, with their Duna Rating change.`
    : `${who} in this match will not be told.`;
  if (input.change.kind === "void") {
    return {
      title: "Void this match?",
      description: `The match is treated as if it did not happen. ${scoreLine(input.before)} is removed and every player's Duna Rating is recalculated.`,
      affected,
      verb: input.notify ? `Void match and notify ${who}` : "Void match",
    };
  }
  return {
    title: "Change this score?",
    description: `${scoreLine(input.before)} becomes ${scoreLine(input.change.sets)}. Every player's Duna Rating is recalculated.`,
    affected,
    verb: input.notify ? `Save score and notify ${who}` : "Save score",
  };
}

/** The mutation input for a confirmed attempt; the key is made once per attempt. */
export function saveInput(input: {
  readonly matchId: string;
  readonly change: MatchChange;
  readonly reason: string;
  readonly notify: boolean;
  readonly idempotencyKey: string;
}) {
  const common = {
    matchId: input.matchId,
    reason: input.reason.trim(),
    notify: input.notify,
    idempotencyKey: input.idempotencyKey,
  };
  return input.change.kind === "void"
    ? ({ kind: "void", ...common } as const)
    : ({
        kind: "edit",
        ...common,
        sets: input.change.sets,
        ...(input.change.winner ? { winner: input.change.winner } : {}),
      } as const);
}
