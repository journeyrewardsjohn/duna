/**
 * Profile-claim identity checks: the pure rules (no database, no Stripe).
 *
 * Owner decision 2026-12-07: a claim on a professional profile asks for a
 * Stripe Identity check (a document plus a live selfie). Everyone else keeps
 * the typed legal name and date of birth that a Super Admin compares with the
 * imported records. A Super Admin may also request a check on any claim.
 * Minors are never verified: a junior's claim goes through their guardian.
 *
 * The check is strongly encouraged, not a hard gate: a player may send the
 * claim without it, and a Super Admin may approve an unverified claim.
 */
import { normalizePersonName } from "../../sand-data/normalize";

/** The Duna Rating at or above which a profile counts as professional. */
export const PROFESSIONAL_DUNA_RATING = 6;

/** What Duna knows about the claimed profile and the claimant. */
export interface ClaimIdentitySignals {
  /** The claimant (the person the profile would join) is under 18. */
  readonly subjectIsMinor: boolean;
  /** `people.is_professional` on the claimed profile. */
  readonly isProfessional: boolean;
  /** A linked `external_player_profiles` row from a professional source. */
  readonly proSourceLinked: boolean;
  /** Imported main-draw results at professional events. */
  readonly mainDrawResults: number;
  /** The claimed profile's highest Duna Rating, if it has one. */
  readonly dunaRating: number | null;
}

export type ClaimIdentityReason = "pro-history" | "duna-rating";

export interface ClaimIdentityRequirement {
  readonly required: boolean;
  readonly reasons: readonly ClaimIdentityReason[];
}

/**
 * Whether a claim needs a Stripe Identity check before it goes to review.
 * Professional = pro-tour history (flag, pro-source link or main-draw
 * results) or a Duna Rating of 6.0 or higher. Never for a minor.
 */
export function claimNeedsIdentityVerification(
  signals: ClaimIdentitySignals,
): ClaimIdentityRequirement {
  if (signals.subjectIsMinor) return { required: false, reasons: [] };
  const reasons: ClaimIdentityReason[] = [];
  if (
    signals.isProfessional ||
    signals.proSourceLinked ||
    signals.mainDrawResults > 0
  ) {
    reasons.push("pro-history");
  }
  if (
    signals.dunaRating !== null &&
    Number.isFinite(signals.dunaRating) &&
    signals.dunaRating >= PROFESSIONAL_DUNA_RATING
  ) {
    reasons.push("duna-rating");
  }
  return { required: reasons.length > 0, reasons };
}

/** Under 18 on `today` (UTC calendar date), from an ISO birth date. */
export function isMinorOn(birthDate: string | null, today: Date): boolean {
  if (!birthDate) return false;
  const [year, month, day] = birthDate.split("-").map(Number);
  if (!year || !month || !day) return false;
  const eighteenth = Date.UTC(year + 18, month - 1, day);
  const todayUtc = Date.UTC(
    today.getUTCFullYear(),
    today.getUTCMonth(),
    today.getUTCDate(),
  );
  return todayUtc < eighteenth;
}

/** A professional source, as the Duna Rating's level rules read it. */
export function isProfessionalSource(slug: string): boolean {
  const source = slug.toLowerCase();
  return (
    source === "bvbinfo" ||
    source.startsWith("avp") ||
    source.startsWith("fivb")
  );
}

/** The four states the player sees. */
export type ClaimIdentityPlayerStatus =
  "not-started" | "in-progress" | "verified" | "needs-another-try";

/** Stripe's stored session status, as the player sees it. */
export function playerStatusFor(
  stored: string | null | undefined,
  lastErrorCode?: string | null,
): ClaimIdentityPlayerStatus {
  if (!stored) return "not-started";
  if (stored === "verified") return "verified";
  if (stored === "processing") return "in-progress";
  if (stored === "canceled" || stored === "redacted")
    return "needs-another-try";
  // requires-input: a fresh session is "in progress" until Stripe reports an
  // error; a session with an error code needs another try.
  return lastErrorCode ? "needs-another-try" : "in-progress";
}

/** What Stripe verified, read once from `verified_outputs`. */
export interface VerifiedIdentity {
  readonly givenName: string | null;
  readonly familyName: string | null;
  /** ISO date, or null when Stripe returned no complete date of birth. */
  readonly birthDate: string | null;
}

/** The Duna profile the verified details are compared with. */
export interface ClaimantProfile {
  readonly legalGivenName: string | null;
  readonly legalFamilyName: string | null;
  readonly birthDate: string | null;
}

export type ClaimIdentityMismatch =
  | "verified-details-missing"
  | "name-differs-from-profile"
  | "birth-date-differs-from-profile"
  | "birth-date-differs-from-claimed-record";

export interface ClaimIdentityComparison {
  readonly matched: boolean;
  readonly reasons: readonly ClaimIdentityMismatch[];
  /** Profile fields that are empty and may be filled from Stripe. */
  readonly fill: {
    readonly legalGivenName?: string;
    readonly legalFamilyName?: string;
    readonly birthDate?: string;
  };
}

function firstToken(value: string): string {
  return value.split(" ")[0] ?? "";
}

/**
 * Compares Stripe's verified name and date of birth with the claimant's
 * profile (`people.legal_given_name`, `legal_family_name`, `birth_date`) and
 * with any birth date the claimed record carries. A profile field that is
 * empty is not a mismatch: it is filled from the verified value (never
 * overwritten). Names compare after normalisation; a verified first name
 * that carries a middle name ("Anna Maria") matches its first word.
 */
export function compareVerifiedIdentity(input: {
  readonly verified: VerifiedIdentity;
  readonly profile: ClaimantProfile;
  readonly claimedRecordBirthDates: readonly string[];
}): ClaimIdentityComparison {
  const { verified, profile } = input;
  const reasons: ClaimIdentityMismatch[] = [];
  const fill: {
    legalGivenName?: string;
    legalFamilyName?: string;
    birthDate?: string;
  } = {};
  if (!verified.givenName || !verified.familyName || !verified.birthDate) {
    reasons.push("verified-details-missing");
  }
  const verifiedGiven = normalizePersonName(verified.givenName ?? "");
  const verifiedFamily = normalizePersonName(verified.familyName ?? "");
  const profileGiven = normalizePersonName(profile.legalGivenName ?? "");
  const profileFamily = normalizePersonName(profile.legalFamilyName ?? "");
  if (verifiedGiven && verifiedFamily) {
    const givenMatches =
      !profileGiven ||
      profileGiven === verifiedGiven ||
      firstToken(profileGiven) === firstToken(verifiedGiven);
    const familyMatches = !profileFamily || profileFamily === verifiedFamily;
    if (!givenMatches || !familyMatches) {
      reasons.push("name-differs-from-profile");
    }
    if (!profileGiven && verified.givenName) {
      fill.legalGivenName = verified.givenName.trim();
    }
    if (!profileFamily && verified.familyName) {
      fill.legalFamilyName = verified.familyName.trim();
    }
  }
  if (verified.birthDate) {
    if (profile.birthDate && profile.birthDate !== verified.birthDate) {
      reasons.push("birth-date-differs-from-profile");
    }
    if (!profile.birthDate) fill.birthDate = verified.birthDate;
    if (
      input.claimedRecordBirthDates.length > 0 &&
      !input.claimedRecordBirthDates.includes(verified.birthDate)
    ) {
      reasons.push("birth-date-differs-from-claimed-record");
    }
  }
  return { matched: reasons.length === 0, reasons, fill };
}

/** Stripe's `dob` object as an ISO date, or null when incomplete. */
export function isoDateOfBirth(
  dob:
    | {
        readonly day?: number | null;
        readonly month?: number | null;
        readonly year?: number | null;
      }
    | null
    | undefined,
): string | null {
  if (!dob?.day || !dob.month || !dob.year) return null;
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${dob.year}-${pad(dob.month)}-${pad(dob.day)}`;
}

/** Plain-language text for each mismatch, for review screens and the MCP. */
export const CLAIM_IDENTITY_MISMATCH_LABELS: Readonly<
  Record<ClaimIdentityMismatch, string>
> = {
  "verified-details-missing":
    "Stripe did not return a complete name and date of birth.",
  "name-differs-from-profile":
    "The verified name differs from the legal name on the Duna profile.",
  "birth-date-differs-from-profile":
    "The verified date of birth differs from the one on the Duna profile.",
  "birth-date-differs-from-claimed-record":
    "The verified date of birth differs from the claimed record's.",
};
