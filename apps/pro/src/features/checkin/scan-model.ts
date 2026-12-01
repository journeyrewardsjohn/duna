/**
 * Check-in at the court, pure: what a scan's answer means (checked in,
 * already checked in, not for here, refused, or waiting for signal), the
 * words, icon, colour roles and haptic of each, the camera's states, and the
 * scans kept on this phone. No React and no network.
 *
 * A result always pairs an icon with words; colour is never the only signal.
 */
import type { GlyphName } from "@duna/ui/native/icons";
import type { NativeColorRole } from "@duna/ui/native/tokens";

export type ScannerMode = "player-check-in" | "fan-ticket";

/** How a scan is kept on the phone (the stored list's own three states). */
export type ScanState = "accepted" | "rejected" | "pending";

/**
 * What a person at the gate needs to tell apart:
 * - `accepted`: checked in, or a valid ticket;
 * - `already`: this pass was used before; nothing changed;
 * - `wrong`: a real pass, but not for this place, day or kind of check;
 * - `refused`: not valid (void, refunded, not confirmed, not a Duna code);
 * - `pending`: no connection; nobody was admitted and it can be retried.
 */
export type ScanOutcome =
  "accepted" | "already" | "wrong" | "refused" | "pending";

export interface ScanResult {
  readonly mode: ScannerMode;
  readonly outcome: ScanOutcome;
  readonly headline: string;
  readonly detail: string;
}

export interface ScanLedgerEntry extends Omit<ScanResult, "outcome"> {
  readonly id: string;
  readonly state: ScanState;
  /** Absent on scans saved by an earlier version: see `outcomeOf`. */
  readonly outcome?: ScanOutcome;
  readonly scannedAt: string;
  /** Kept only while a scan waits for signal, so it can be sent again. */
  readonly payload?: string;
}

export const DEVICE_KEY = "duna-pro-scanner-device-v1";
export const LEDGER_KEY = "duna-pro-scanner-ledger-v1";
export const LEDGER_LIMIT = 100;

/** The haptic of a result: each outcome is felt differently. */
export type ScanHaptic = "success" | "repeat" | "refused" | "saved";

export interface OutcomeLook {
  readonly icon: GlyphName;
  readonly ink: NativeColorRole;
  readonly wash: NativeColorRole;
  /** The outcome in two or three words, said before the details. */
  readonly label: string;
  readonly haptic: ScanHaptic;
}

export const OUTCOME_LOOK: Readonly<Record<ScanOutcome, OutcomeLook>> = {
  accepted: {
    icon: "success",
    ink: "positive",
    wash: "positive-wash",
    label: "Checked in",
    haptic: "success",
  },
  already: {
    icon: "undo",
    ink: "warning",
    wash: "warning-wash",
    label: "Already checked in",
    haptic: "repeat",
  },
  wrong: {
    icon: "block",
    ink: "danger",
    wash: "danger-wash",
    label: "Not for here",
    haptic: "refused",
  },
  refused: {
    icon: "close",
    ink: "danger",
    wash: "danger-wash",
    label: "Not valid",
    haptic: "refused",
  },
  pending: {
    icon: "clock",
    ink: "text-2",
    wash: "surface-sunken",
    label: "Waiting for signal",
    haptic: "saved",
  },
};

/** How an outcome is kept in the stored list. */
export function stateOf(outcome: ScanOutcome): ScanState {
  return outcome === "accepted"
    ? "accepted"
    : outcome === "pending"
      ? "pending"
      : "rejected";
}

/** The outcome of a stored scan, older ones included. */
export function outcomeOf(
  entry: Pick<ScanLedgerEntry, "state" | "outcome" | "headline">,
): ScanOutcome {
  if (entry.outcome) return entry.outcome;
  if (entry.state === "accepted") return "accepted";
  if (entry.state === "pending") return "pending";
  return /already/i.test(entry.headline) ? "already" : "refused";
}

/** A slug the server sent, in words ("not-registered-today" → "not registered today"). */
function words(slug: string | undefined): string {
  return (slug ?? "").replaceAll(/[-_]+/g, " ").trim();
}

export interface MemberAnswer {
  readonly accepted: boolean;
  readonly duplicate: boolean;
  readonly reason?: string;
  readonly playerName?: string;
  readonly activity?: { readonly title: string };
}

/** A Duna Membership or Member ID, checked in to today's activity. */
export function memberResult(answer: MemberAnswer): ScanResult {
  const mode = "player-check-in" as const;
  const who = answer.playerName ?? "This member";
  if (answer.accepted)
    return {
      mode,
      outcome: "accepted",
      headline: answer.playerName ?? "Member checked in",
      detail: `${answer.activity?.title ?? "Today's activity"} · check-in recorded`,
    };
  if (answer.duplicate || answer.reason === "already-checked-in")
    return {
      mode,
      outcome: "already",
      headline: "Already checked in",
      detail: `${who} was checked in earlier${
        answer.activity ? ` for ${answer.activity.title}` : ""
      }. Nothing changed.`,
    };
  if (answer.reason === "not-registered-today")
    return {
      mode,
      outcome: "wrong",
      headline: "Not booked here today",
      detail: `${who} has nothing booked at this club today. No entry granted.`,
    };
  if (answer.reason === "member-not-found")
    return {
      mode,
      outcome: "wrong",
      headline: "Membership not found here",
      detail: "This membership is not known to this club. No entry granted.",
    };
  return {
    mode,
    outcome: "refused",
    headline: answer.playerName ?? "Membership not valid here",
    detail: `${words(answer.reason) || "Not eligible"} · no entry granted`,
  };
}

export interface RegistrationAnswer {
  readonly accepted: boolean;
  readonly duplicate: boolean;
  readonly reason?: string;
  readonly registrationStatus: string;
  readonly playerName: string;
  readonly eventTitle: string;
}

/** A player's registration code for one event. */
export function registrationResult(answer: RegistrationAnswer): ScanResult {
  const mode = "player-check-in" as const;
  if (answer.accepted)
    return {
      mode,
      outcome: "accepted",
      headline: answer.playerName,
      detail: `${answer.eventTitle} · attendance recorded`,
    };
  if (answer.duplicate || answer.reason === "already-checked-in")
    return {
      mode,
      outcome: "already",
      headline: "Already checked in",
      detail: `${answer.playerName} was checked in earlier for ${answer.eventTitle}. Nothing changed.`,
    };
  return {
    mode,
    outcome: "refused",
    headline: "Registration not valid",
    detail: `${answer.playerName} · ${
      words(answer.reason) || words(answer.registrationStatus)
    } · no entry granted`,
  };
}

export interface TicketAnswer {
  readonly accepted: boolean;
  readonly duplicate: boolean;
  readonly reason?: string;
  readonly ticketStatus: string;
  readonly ownerName?: string;
  readonly ticketName?: string;
  readonly eventTitle?: string;
}

/** A spectator's ticket. */
export function ticketResult(answer: TicketAnswer): ScanResult {
  const mode = "fan-ticket" as const;
  const what = `${answer.ticketName ?? "Admission"} · ${answer.eventTitle ?? "Duna event"}`;
  if (answer.accepted)
    return {
      mode,
      outcome: "accepted",
      headline: answer.ownerName ?? "Ticket valid",
      detail: what,
    };
  if (answer.duplicate || answer.reason === "already-scanned")
    return {
      mode,
      outcome: "already",
      headline: "Ticket already used",
      detail: `${what}. It was scanned earlier. No second entry.`,
    };
  return {
    mode,
    outcome: "refused",
    headline: "Ticket not valid",
    detail: `${words(answer.reason) || words(answer.ticketStatus)} · no entry granted`,
  };
}

export type CredentialKind =
  "member" | "player-registration" | "fan-ticket" | "unknown";

/**
 * A code that cannot be checked in the chosen mode: the other kind of pass
 * (switch mode), or not a Duna code at all. `null` when it can be sent.
 */
export function mismatchResult(
  mode: ScannerMode,
  found: CredentialKind,
): ScanResult | null {
  if (mode === "player-check-in") {
    if (found === "member" || found === "player-registration") return null;
    return found === "fan-ticket"
      ? {
          mode,
          outcome: "wrong",
          headline: "This is a spectator ticket",
          detail: "Switch to Tickets to admit spectators.",
        }
      : {
          mode,
          outcome: "refused",
          headline: "Not a Duna player code",
          detail:
            "Scan a Duna Membership code or a registration code, or type the 6-character Member ID.",
        };
  }
  if (found === "fan-ticket") return null;
  return found === "unknown"
    ? {
        mode,
        outcome: "refused",
        headline: "Not a Duna ticket",
        detail:
          "Use the ticket's own code from the wallet or the ticket email.",
      }
    : {
        mode,
        outcome: "wrong",
        headline:
          found === "member"
            ? "This is a Duna Membership"
            : "This is a player registration",
        detail: "Switch to Player check-in for this code.",
      };
}

/** Not signed in to the club (or a preview build): nobody is admitted. */
export function notLiveResult(mode: ScannerMode): ScanResult {
  return {
    mode,
    outcome: "refused",
    headline: "Live checking is not available",
    detail: "Sign in to the event's organization before admitting anyone.",
  };
}

export function isConnectivityFailure(reason: unknown): boolean {
  const message = reason instanceof Error ? reason.message : String(reason);
  return /network|fetch|offline|connection|timed out|timeout/i.test(message);
}

/**
 * A scan the server did not answer with a result: no signal (kept to send
 * again), a pass that belongs elsewhere (not found, or not this club's), or
 * a refusal in Duna's words.
 */
export function failureResult(
  mode: ScannerMode,
  reason: unknown,
  code: string | undefined,
): ScanResult {
  if (isConnectivityFailure(reason))
    return {
      mode,
      outcome: "pending",
      headline: "Waiting for signal",
      detail:
        "No entry was granted. The scan is saved on this phone: send it again when you are back online.",
    };
  const message =
    reason instanceof Error && reason.message.length <= 240
      ? reason.message
      : undefined;
  if (code === "NOT_FOUND" || code === "FORBIDDEN")
    return {
      mode,
      outcome: "wrong",
      headline:
        code === "FORBIDDEN"
          ? "Not for this club's event"
          : "Pass not found for this club",
      detail: `${message ?? "This pass belongs to another event or club."} No entry granted.`,
    };
  return {
    mode,
    outcome: "refused",
    headline: "Not admitted",
    detail: message ?? "Duna could not check this code. No entry granted.",
  };
}

/** A result as it is kept on the phone. The code itself is kept only while pending. */
export function ledgerEntry(
  result: ScanResult,
  input: {
    readonly id: string;
    readonly scannedAt: string;
    readonly payload: string;
  },
): ScanLedgerEntry {
  return {
    id: input.id,
    mode: result.mode,
    state: stateOf(result.outcome),
    outcome: result.outcome,
    headline: result.headline,
    detail: result.detail,
    scannedAt: input.scannedAt,
    ...(result.outcome === "pending" ? { payload: input.payload } : {}),
  };
}

/** The stored list read back: bad rows dropped, older rows understood. */
export function readLedger(raw: string | null): ScanLedgerEntry[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    // An unreadable list is dropped; the server's own scan record is intact.
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter(
      (entry): entry is ScanLedgerEntry =>
        typeof entry === "object" &&
        entry !== null &&
        typeof (entry as ScanLedgerEntry).id === "string" &&
        typeof (entry as ScanLedgerEntry).headline === "string",
    )
    .map((entry): ScanLedgerEntry => ({
      ...entry,
      mode: entry.mode === "fan-ticket" ? "fan-ticket" : "player-check-in",
    }))
    .slice(0, LEDGER_LIMIT);
}

export interface ScanTotals {
  readonly accepted: number;
  readonly rejected: number;
  readonly pending: number;
}

export function ledgerTotals(ledger: readonly ScanLedgerEntry[]): ScanTotals {
  return {
    accepted: ledger.filter((entry) => entry.state === "accepted").length,
    rejected: ledger.filter((entry) => entry.state === "rejected").length,
    pending: ledger.filter((entry) => entry.state === "pending").length,
  };
}

/**
 * Whether what was typed is cleared after a result: only when Duna took the
 * code (checked in, or already used). A typo, a refusal or no signal leaves
 * it in the field to fix or send again.
 */
export function clearsTyped(outcome: ScanOutcome): boolean {
  return outcome === "accepted" || outcome === "already";
}

export type CameraState =
  "unavailable" | "checking" | "ask" | "denied" | "ready";

/**
 * The camera's state. `ask` shows Duna's own reason first; the system's
 * question comes only after the person presses Continue. `denied` cannot be
 * asked again from the app: Settings can change it.
 */
export function cameraState(input: {
  /** A camera exists and mounted (false on a simulator and on the web). */
  readonly available: boolean;
  readonly permission:
    | { readonly granted: boolean; readonly canAskAgain: boolean }
    | null
    | undefined;
}): CameraState {
  if (!input.available) return "unavailable";
  if (!input.permission) return "checking";
  if (input.permission.granted) return "ready";
  return input.permission.canAskAgain ? "ask" : "denied";
}

export const CHECKIN_COPY = {
  ask: {
    title: "Scan with the camera",
    text: "Duna Pro uses this phone's camera to read a pass's code, only while Check in is open. Nothing is recorded or saved. Your phone asks you next.",
    action: "Continue",
  },
  denied: {
    title: "The camera is turned off for Duna Pro",
    text: "Turn on Camera for Duna Pro in Settings to scan passes. You can still check people in by typing their code.",
    action: "Open Settings",
  },
  unavailable: {
    title: "No camera on this device",
    text: "This device has no camera Duna Pro can use (a simulator, for example). Check people in by typing their code.",
  },
  manual: {
    title: "Check in by code",
    player: "The 6-character Member ID, or a pasted code",
    ticket: "The ticket's code, pasted",
    typeInstead: "Type a code instead",
  },
} as const;
