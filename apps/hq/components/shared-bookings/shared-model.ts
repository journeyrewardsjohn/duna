/**
 * Shared bookings in HQ: the pure parts of the settings form, the split
 * state on a booking and the balances-owed list. Limits, defaults and the
 * rule's words come from `@duna/core` (the constants the server enforces);
 * nothing here decides a deadline, an amount or who may see money. Tested in
 * `shared-model.test.ts`.
 */
import type {
  BalanceOwedRow,
  SharedBookingSettingsOutput,
  SharedBookingStatusOutput,
} from "@duna/api";
import {
  normalizeSharedBookingSettings,
  SHARED_BOOKING_SETTING_LIMITS,
  sharedBookingRules,
  type RuleQuestion,
  type SharedBookingSettings,
} from "@duna/core";

export type SharedSettings = SharedBookingSettingsOutput;
export type SplitStatus = SharedBookingStatusOutput;
export type SplitShare = SplitStatus["shares"][number];
export type BalanceRow = BalanceOwedRow;

export type TimerKey = keyof typeof SHARED_BOOKING_SETTING_LIMITS;

export interface TimerField {
  readonly key: TimerKey;
  readonly label: string;
  /** What the number does, in a line. */
  readonly help: string;
  readonly min: number;
  readonly max: number;
}

const TIMER_COPY: Readonly<
  Record<TimerKey, Pick<TimerField, "label" | "help">>
> = {
  graceHours: {
    label: "Time to pay after a failed charge (hours)",
    help: "How long a booking owner has to pay once their automatic charge fails, before it becomes a balance owed.",
  },
  halfHoldHours: {
    label: "Half the players: hold the court until (hours before)",
    help: "An open match with half its players keeps its court until this long before the start.",
  },
  lastSeatHoldHours: {
    label: "One player short: hold the court until (hours before)",
    help: "An open match missing one player keeps its court until this long before the start.",
  },
  autoCancelHours: {
    label: "Cancel a match that is not full (hours before)",
    help: "An open match still not full this long before the start is cancelled and everyone is refunded.",
  },
};

/** The numbers a club may change, with the limits the server enforces. */
export const timerFields: readonly TimerField[] = (
  Object.keys(SHARED_BOOKING_SETTING_LIMITS) as TimerKey[]
).map((key) => ({
  key,
  ...TIMER_COPY[key],
  ...SHARED_BOOKING_SETTING_LIMITS[key],
}));

export const graceField = timerFields.find(
  (field) => field.key === "graceHours",
)!;
export const openMatchFields = timerFields.filter(
  (field) => field.key !== "graceHours",
);

/** "Duna's default is 48 hours. Between 1 and 168." */
export function timerHint(
  field: TimerField,
  defaults: SharedBookingSettings,
): string {
  const usual = defaults[field.key];
  return `Duna’s default is ${usual} ${usual === 1 ? "hour" : "hours"}. Between ${field.min} and ${field.max}.`;
}

/** The values a form holds: the switch and the four numbers (empty while typing). */
export type SettingsDraft = {
  readonly sharedPaymentEnabled: boolean;
} & Readonly<Record<TimerKey, number | null>>;

export function draftOf(settings: SharedBookingSettings): SettingsDraft {
  return {
    sharedPaymentEnabled: settings.sharedPaymentEnabled,
    graceHours: settings.graceHours,
    halfHoldHours: settings.halfHoldHours,
    lastSeatHoldHours: settings.lastSeatHoldHours,
    autoCancelHours: settings.autoCancelHours,
  };
}

/** What is wrong with a number, in words; nothing when it can be saved. */
export function timerProblem(
  field: TimerField,
  value: number | null,
): string | undefined {
  if (value === null || !Number.isFinite(value)) return "Enter a number.";
  if (!Number.isInteger(value)) return "Use whole hours.";
  if (value < field.min || value > field.max) {
    return `Between ${field.min} and ${field.max} hours.`;
  }
  return undefined;
}

export function draftProblems(
  draft: SettingsDraft,
): Partial<Record<TimerKey, string>> {
  const problems: Partial<Record<TimerKey, string>> = {};
  for (const field of timerFields) {
    const problem = timerProblem(field, draft[field.key]);
    if (problem) problems[field.key] = problem;
  }
  return problems;
}

/**
 * The settings a draft would be saved as. The server keeps the timers in
 * order (half the players never holds for less time than one short; a match
 * is never cancelled before its last hold ends) with this same function, so
 * the preview and the save agree.
 */
export function settingsOf(
  draft: SettingsDraft,
  saved: SharedBookingSettings,
): SharedBookingSettings {
  return normalizeSharedBookingSettings({
    sharedPaymentEnabled: draft.sharedPaymentEnabled,
    graceHours: draft.graceHours ?? saved.graceHours,
    halfHoldHours: draft.halfHoldHours ?? saved.halfHoldHours,
    lastSeatHoldHours: draft.lastSeatHoldHours ?? saved.lastSeatHoldHours,
    autoCancelHours: draft.autoCancelHours ?? saved.autoCancelHours,
  });
}

/** Numbers the save would adjust to keep the timers in order, in words. */
export function adjustments(
  draft: SettingsDraft,
  next: SharedBookingSettings,
): readonly string[] {
  return openMatchFields.flatMap((field) => {
    const typed = draft[field.key];
    if (typed === null || timerProblem(field, typed)) return [];
    return typed === next[field.key]
      ? []
      : [
          `“${field.label}” is saved as ${next[field.key]}, so the timers stay in order.`,
        ];
  });
}

/** Only what changed, for `setSettings` (a partial update). */
export function changedSettings(
  next: SharedBookingSettings,
  saved: SharedBookingSettings,
): Partial<SharedBookingSettings> {
  const changed: Partial<Record<keyof SharedBookingSettings, unknown>> = {};
  for (const key of Object.keys(next) as (keyof SharedBookingSettings)[]) {
    if (next[key] !== saved[key]) changed[key] = next[key];
  }
  return changed as Partial<SharedBookingSettings>;
}

const answersFor = (settings: SharedBookingSettings) =>
  new Map(
    sharedBookingRules(settings)
      .flatMap((section) => section.questions)
      .map((entry) => [entry.question, entry.answer]),
  );

/** The questions whose answer a club's settings change (two far-apart sets differ). */
const settingQuestions = (() => {
  const high = answersFor({
    sharedPaymentEnabled: true,
    graceHours: 167,
    halfHoldHours: 71,
    lastSeatHoldHours: 47,
    autoCancelHours: 23,
  });
  const low = answersFor({
    sharedPaymentEnabled: true,
    graceHours: 2,
    halfHoldHours: 3,
    lastSeatHoldHours: 2,
    autoCancelHours: 1,
  });
  return new Set(
    [...high.keys()].filter(
      (question) => high.get(question) !== low.get(question),
    ),
  );
})();

/**
 * The rule as players read it with these values: Duna's own sentences
 * (`sharedBookingRules`), keeping only the ones a club's settings change.
 */
export function rulePreview(
  settings: SharedBookingSettings,
): readonly RuleQuestion[] {
  return sharedBookingRules(settings)
    .flatMap((section) => section.questions)
    .filter((entry) => settingQuestions.has(entry.question));
}

/** A short value for the Settings overview row. */
export function settingsSummary(settings: SharedBookingSettings): string {
  return settings.sharedPaymentEnabled
    ? `Shared payment on · ${settings.graceHours} h to pay after a failed charge`
    : "Shared payment off · courts are paid in full";
}

/* ------------------------------------------------------------------ */
/* A booking's split                                                    */
/* ------------------------------------------------------------------ */

export interface StateWords {
  readonly label: string;
  readonly icon: "check" | "clock" | "close" | "info";
  readonly tone: "positive" | "attention" | "neutral";
}

const SHARE_WORDS: Readonly<
  Record<NonNullable<SplitShare["state"]>, StateWords>
> = {
  paid: { label: "Share paid", icon: "check", tone: "positive" },
  unpaid: { label: "Share unpaid", icon: "clock", tone: "attention" },
  paying: { label: "Paying now", icon: "clock", tone: "attention" },
  covered: { label: "Covered by the owner", icon: "info", tone: "neutral" },
  removed: { label: "Removed", icon: "close", tone: "neutral" },
};

/** A share's state; nothing at all when the server sent none (a coach). */
export function shareWords(state: SplitShare["state"]): StateWords | undefined {
  return state ? SHARE_WORDS[state] : undefined;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Whether a schedule item can have a split to ask the server for: a real
 * booking has a booking id; of the demo day's fixtures only the court hire
 * stands for the demo's shared booking. Anything else is not asked about.
 */
export function mayHaveSplit(item: {
  readonly id: string;
  readonly source: string;
}): boolean {
  return item.source === "demo"
    ? item.id.endsWith("-hire")
    : UUID.test(item.id);
}

/** Whether a booking's cost is shared (the panel shows nothing otherwise). */
export function isShared(status: SplitStatus): boolean {
  return status.rule !== "full";
}

/** Whether the server sent who has paid (the front desk and money roles). */
export function showsPaidState(status: SplitStatus): boolean {
  return status.shares.some((share) => share.state !== undefined);
}

/** A share the desk can record as paid: unpaid, and the server said so. */
export function deskPayable(share: SplitShare): boolean {
  return share.state === "unpaid";
}

/**
 * The one share being recorded at the desk, as the server quoted it for the
 * person collecting (`operator.sharedBookings.deskShareQuote`).
 */
export interface DeskShareQuote {
  readonly participantId: string;
  readonly displayName: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly payable: boolean;
}

/**
 * The words of a desk payment's confirmation: "Record $20.00 from Jonah
 * Kim" once the server has quoted the share, and the player's name alone
 * until then. The amount is the quote's, never worked out here.
 */
export function deskRecordWords(input: {
  readonly displayName: string;
  readonly quote?: DeskShareQuote | undefined;
  readonly format: (amountMinor: number, currency: string) => string;
}): {
  readonly line: string;
  readonly amount?: string;
} {
  if (!input.quote) {
    return { line: `Record ${input.displayName}’s share as paid` };
  }
  const amount = input.format(input.quote.amountMinor, input.quote.currency);
  return { line: `Record ${amount} from ${input.quote.displayName}`, amount };
}

export const deskMethods = [
  { value: "cash", label: "Cash" },
  { value: "card-at-desk-external", label: "Card, on the club’s own terminal" },
  { value: "other", label: "Another way" },
] as const;
export type DeskMethod = (typeof deskMethods)[number]["value"];

/* ------------------------------------------------------------------ */
/* Balances owed                                                        */
/* ------------------------------------------------------------------ */

const BALANCE_WORDS: Readonly<Record<BalanceRow["status"], StateWords>> = {
  "action-required": {
    label: "Asked to pay",
    icon: "clock",
    tone: "attention",
  },
  owed: { label: "Owed", icon: "info", tone: "attention" },
  waived: { label: "Waived", icon: "check", tone: "neutral" },
};

export function balanceWords(status: BalanceRow["status"]): StateWords {
  return BALANCE_WORDS[status];
}

/** The instant a balance has been open since, as the server recorded it. */
export function balanceSince(row: BalanceRow): string {
  return row.owedAt ?? row.bookingStartsAt;
}

/** A waive reason the server accepts: at least three characters. */
export function waiveReasonProblem(reason: string): string | undefined {
  const trimmed = reason.trim();
  if (trimmed.length < 3) return "Say why in a few words.";
  if (trimmed.length > 500) return "Keep it under 500 characters.";
  return undefined;
}
