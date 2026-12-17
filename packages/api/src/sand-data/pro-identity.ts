/**
 * Identity evidence for professional source players (pure, no database).
 *
 * A source row (an FIVB, AVP or BVBInfo player) is scored against every Duna
 * person who could be the same player. Name alone decides little; the strong
 * evidence is who they play with and whether another source already put a
 * linked person in exactly their seat of the same match.
 *
 * The decision is deliberately asymmetric: Duna may link a source row to an
 * unclaimed profile on its own when the evidence is overwhelming, and never
 * to a claimed (or claim-pending) account or a minor. Those stay suggestions
 * for a super admin, with the evidence laid out.
 */
import { comparablePersonName } from "./normalize";

/** Exact (or exactly reversed) name. */
export const NAME_EXACT_BPS = 9_500;
/** Same surname and first initial. */
export const NAME_INITIAL_BPS = 7_000;
/** Same surname only. */
export const NAME_SURNAME_BPS = 5_000;
/** A shared name part of three letters or more ("Evandro" in a full name). */
export const NAME_TOKEN_BPS = 4_000;
/** A name that does not match but the seat evidence names this person. */
export const SEAT_ONLY_BPS = 3_000;

export const COUNTRY_MATCH_BONUS = 150;
export const COUNTRY_CONFLICT_PENALTY = 2_000;
export const BIRTH_DATE_MATCH_BONUS = 400;
export const OTHER_SOURCE_BONUS = 100;
export const SHARED_PARTNER_ONE_BONUS = 600;
export const SHARED_PARTNER_MANY_BONUS = 1_200;
export const SEAT_ONE_BONUS = 1_500;
export const SEAT_MANY_BONUS = 2_500;
export const SCORE_CEILING = 9_990;

/** Corroborated evidence must reach this to link on its own. */
export const AUTO_LINK_THRESHOLD_BPS = 9_800;
/** The best candidate must lead the next by this much. */
export const AUTO_LINK_MARGIN_BPS = 1_000;
/** Below this a candidate is not even offered as a suggestion. */
export const SUGGESTION_FLOOR_BPS = 5_000;

export interface IdentitySubject {
  readonly sourceSlug: string;
  readonly externalPersonId: string;
  readonly displayName: string;
  readonly isProfessional: boolean;
  readonly countryCode?: string | null;
  readonly birthDate?: string | null;
  /** Gender from the source profile or the subject's own matches. */
  readonly genderCategory?: string | null;
  /** Linked partners in the subject's own matches: person id -> matches together. */
  readonly partnerPersonIds: ReadonlyMap<string, number>;
  /**
   * People another source put in the subject's seat of the same match
   * (same day, same score, the same linked partner or same names): person id
   * -> distinct matches.
   */
  readonly seatPersonIds: ReadonlyMap<string, number>;
  /** Candidates a person already rejected for this source row. */
  readonly rejectedPersonIds?: ReadonlySet<string>;
  /**
   * The id is a stand-in the importer made up for a seat (an official
   * roster name without a player id), so the same person may well be
   * linked in this source under the real id.
   */
  readonly syntheticId?: boolean;
}

export interface IdentityCandidate {
  readonly personId: string;
  readonly displayName: string;
  readonly handle?: string;
  readonly profileClaimStatus: string;
  readonly isProfessional: boolean;
  readonly isMinor: boolean;
  readonly genderCategory?: string | null;
  readonly birthDate?: string | null;
  /** Countries from the public profile and linked source rows. */
  readonly countryCodes: readonly string[];
  /** Source slugs already linked to this person, one entry per source row. */
  readonly linkedSources: readonly string[];
  /** Partners in this person's existing match history: person id -> matches. */
  readonly partnerPersonIds: ReadonlyMap<string, number>;
}

export interface IdentityEvidence {
  readonly personId: string;
  readonly displayName: string;
  readonly handle?: string;
  readonly profileClaimStatus: string;
  /** Stored score, 0..9 990. */
  readonly scoreBps: number;
  /** The same evidence without the ceiling; ranks and measures the lead. */
  readonly rawScoreBps: number;
  readonly nameBps: number;
  readonly nameRule:
    "exact" | "reversed" | "initial" | "surname" | "token" | "none";
  readonly country: "match" | "conflict" | "unknown";
  readonly birthDate: "match" | "conflict" | "unknown";
  readonly gender: "match" | "conflict" | "unknown";
  readonly sharedPartnerMatches: number;
  readonly sharedPartnerIds: readonly string[];
  readonly seatMatches: number;
  readonly otherSources: readonly string[];
  /** Same source already linked to this person under another id. */
  readonly sameSourceConflict: boolean;
  /** Reasons the candidate may never be linked automatically. */
  readonly vetoes: readonly string[];
}

export type IdentityDecision =
  | {
      readonly action: "link";
      readonly rule: "exact-name-unclaimed" | "corroborated" | "seat-confirmed";
      readonly best: IdentityEvidence;
      readonly runnerUp?: IdentityEvidence;
    }
  | {
      readonly action: "suggest";
      readonly best: IdentityEvidence;
      readonly runnerUp?: IdentityEvidence;
      readonly heldBecause: string;
    }
  | {
      readonly action: "none";
      readonly heldBecause: string;
      readonly runnerUp?: IdentityEvidence;
    };

export function nameEvidence(
  externalName: string,
  candidateName: string,
): { readonly bps: number; readonly rule: IdentityEvidence["nameRule"] } {
  const external = comparablePersonName(externalName);
  const candidate = comparablePersonName(candidateName);
  if (!external || !candidate) return { bps: 0, rule: "none" };
  if (external === candidate) return { bps: NAME_EXACT_BPS, rule: "exact" };
  const externalParts = external.split(" ");
  const candidateParts = candidate.split(" ");
  if (
    externalParts.length === 2 &&
    candidateParts.length === 2 &&
    externalParts[0] === candidateParts[1] &&
    externalParts[1] === candidateParts[0]
  ) {
    return { bps: NAME_EXACT_BPS, rule: "reversed" };
  }
  const externalLast = externalParts.at(-1);
  const candidateLast = candidateParts.at(-1);
  if (externalLast === candidateLast) {
    return externalParts[0]?.[0] === candidateParts[0]?.[0]
      ? { bps: NAME_INITIAL_BPS, rule: "initial" }
      : { bps: NAME_SURNAME_BPS, rule: "surname" };
  }
  return namesShareToken(external, candidate)
    ? { bps: NAME_TOKEN_BPS, rule: "token" }
    : { bps: 0, rule: "none" };
}

/** Two comparable names share a name part of three letters or more. */
export function namesShareToken(left: string, right: string): boolean {
  const tokens = new Set(
    comparablePersonName(left)
      .split(" ")
      .filter((token) => token.length >= 3),
  );
  return comparablePersonName(right)
    .split(" ")
    .some((token) => token.length >= 3 && tokens.has(token));
}

function compare(
  left: string | null | undefined,
  right: string | null | undefined,
): "match" | "conflict" | "unknown" {
  const a = left?.trim().toLowerCase();
  const b = right?.trim().toLowerCase();
  if (!a || !b) return "unknown";
  return a === b ? "match" : "conflict";
}

function countryEvidence(
  subject: string | null | undefined,
  candidate: readonly string[],
): "match" | "conflict" | "unknown" {
  const code = subject?.trim().toUpperCase();
  const known = candidate.map((value) => value.trim().toUpperCase());
  if (!code || known.length === 0) return "unknown";
  return known.includes(code) ? "match" : "conflict";
}

/** One candidate's score and the evidence behind it. */
export function scoreIdentityCandidate(
  subject: IdentitySubject,
  candidate: IdentityCandidate,
): IdentityEvidence {
  const name = nameEvidence(subject.displayName, candidate.displayName);
  const seatMatches = subject.seatPersonIds.get(candidate.personId) ?? 0;
  const sharedPartnerIds: string[] = [];
  let sharedPartnerMatches = 0;
  for (const [partnerId, count] of subject.partnerPersonIds) {
    if (partnerId === candidate.personId) continue;
    const theirs = candidate.partnerPersonIds.get(partnerId) ?? 0;
    if (theirs > 0) {
      sharedPartnerIds.push(partnerId);
      sharedPartnerMatches += Math.min(count, theirs);
    }
  }
  const country = countryEvidence(subject.countryCode, candidate.countryCodes);
  const birthDate = compare(subject.birthDate, candidate.birthDate);
  const gender = compare(subject.genderCategory, candidate.genderCategory);
  const otherSources = [
    ...new Set(
      candidate.linkedSources.filter((slug) => slug !== subject.sourceSlug),
    ),
  ].sort();
  const sameSourceConflict = candidate.linkedSources.includes(
    subject.sourceSlug,
  );
  const vetoes: string[] = [];
  if (birthDate === "conflict") vetoes.push("birth-date-differs");
  if (gender === "conflict") vetoes.push("gender-differs");
  if (candidate.isMinor) vetoes.push("candidate-is-minor");
  if (sameSourceConflict && !subject.syntheticId) {
    vetoes.push("already-linked-in-this-source");
  }
  if (subject.rejectedPersonIds?.has(candidate.personId)) {
    vetoes.push("rejected-by-admin");
  }
  if (candidate.profileClaimStatus !== "unclaimed") {
    vetoes.push("claimed-account");
  }

  let score = name.bps > 0 ? name.bps : seatMatches > 0 ? SEAT_ONLY_BPS : 0;
  if (score > 0) {
    if (country === "match") score += COUNTRY_MATCH_BONUS;
    if (country === "conflict") score -= COUNTRY_CONFLICT_PENALTY;
    if (birthDate === "match") score += BIRTH_DATE_MATCH_BONUS;
    if (otherSources.length > 0) score += OTHER_SOURCE_BONUS;
    if (sharedPartnerMatches >= 2) score += SHARED_PARTNER_MANY_BONUS;
    else if (sharedPartnerMatches === 1) score += SHARED_PARTNER_ONE_BONUS;
    if (seatMatches >= 2) score += SEAT_MANY_BONUS;
    else if (seatMatches === 1) score += SEAT_ONE_BONUS;
  }
  // A hard conflict leaves the candidate visible for a person but last.
  if (
    birthDate === "conflict" ||
    gender === "conflict" ||
    subject.rejectedPersonIds?.has(candidate.personId)
  ) {
    score = Math.min(score, SUGGESTION_FLOOR_BPS - 1);
  }
  return {
    personId: candidate.personId,
    displayName: candidate.displayName,
    handle: candidate.handle,
    profileClaimStatus: candidate.profileClaimStatus,
    scoreBps: Math.max(0, Math.min(SCORE_CEILING, score)),
    rawScoreBps: Math.max(0, score),
    nameBps: name.bps,
    nameRule: name.rule,
    country,
    birthDate,
    gender,
    sharedPartnerMatches,
    sharedPartnerIds: sharedPartnerIds.sort(),
    seatMatches,
    otherSources,
    sameSourceConflict,
    vetoes,
  };
}

/** Every candidate with any evidence, best first. */
export function rankIdentityCandidates(
  subject: IdentitySubject,
  candidates: readonly IdentityCandidate[],
): readonly IdentityEvidence[] {
  return candidates
    .map((candidate) => scoreIdentityCandidate(subject, candidate))
    .filter((evidence) => evidence.scoreBps > 0)
    .sort(
      (left, right) =>
        right.rawScoreBps - left.rawScoreBps ||
        right.seatMatches - left.seatMatches ||
        left.personId.localeCompare(right.personId),
    );
}

/**
 * Link, suggest or leave alone. Linking needs an unclaimed adult profile, no
 * veto, a clear lead, and either today's exact-name rule for a professional
 * row or corroborated evidence above the strict threshold.
 */
export function decideIdentity(
  subject: IdentitySubject,
  ranked: readonly IdentityEvidence[],
): IdentityDecision {
  const [best, runnerUp] = ranked;
  if (!best || best.scoreBps < SUGGESTION_FLOOR_BPS) {
    return {
      action: "none",
      heldBecause: best ? "weak-evidence" : "no-candidate",
      runnerUp: best,
    };
  }
  // Uncapped, so two strong candidates near the ceiling still need a real gap.
  const margin = best.rawScoreBps - (runnerUp?.rawScoreBps ?? 0);
  const fullName =
    comparablePersonName(subject.displayName).split(" ").length >= 2;
  const corroborated = best.seatMatches >= 1 || best.sharedPartnerMatches >= 2;
  const held = (heldBecause: string): IdentityDecision => ({
    action: "suggest",
    best,
    runnerUp,
    heldBecause,
  });
  if (best.vetoes.length > 0) return held(best.vetoes[0]!);
  if (margin < AUTO_LINK_MARGIN_BPS) return held("close-runner-up");
  // Other records put this person in exactly this seat, and the names are
  // compatible: near-certain even for a one-word name ("Evandro").
  if (
    best.nameBps >= NAME_TOKEN_BPS &&
    best.country !== "conflict" &&
    best.seatMatches >= 1 &&
    (best.seatMatches >= 2 ||
      (best.sharedPartnerMatches >= 1 &&
        best.seatMatches + best.sharedPartnerMatches >= 3))
  ) {
    return { action: "link", rule: "seat-confirmed", best, runnerUp };
  }
  if (!fullName) return held("single-name");
  if (
    best.nameRule === "exact" &&
    subject.isProfessional &&
    best.country !== "conflict" &&
    best.scoreBps >= NAME_EXACT_BPS
  ) {
    return { action: "link", rule: "exact-name-unclaimed", best, runnerUp };
  }
  if (
    best.nameBps >= NAME_INITIAL_BPS &&
    corroborated &&
    best.scoreBps >= AUTO_LINK_THRESHOLD_BPS
  ) {
    return { action: "link", rule: "corroborated", best, runnerUp };
  }
  return held(corroborated ? "below-threshold" : "name-only");
}

/** The evidence as stored in external_player_profiles.mapping_evidence. */
export function identityEvidenceRecord(
  decision: IdentityDecision,
  now: Date,
): Record<string, unknown> {
  const candidate = (evidence: IdentityEvidence | undefined) =>
    evidence
      ? {
          personId: evidence.personId,
          displayName: evidence.displayName,
          handle: evidence.handle,
          claimStatus: evidence.profileClaimStatus,
          scoreBps: evidence.scoreBps,
          nameBps: evidence.nameBps,
          nameRule: evidence.nameRule,
          country: evidence.country,
          birthDate: evidence.birthDate,
          gender: evidence.gender,
          sharedPartnerMatches: evidence.sharedPartnerMatches,
          sharedPartnerIds: evidence.sharedPartnerIds.slice(0, 6),
          seatMatches: evidence.seatMatches,
          otherSources: evidence.otherSources,
          vetoes: evidence.vetoes,
        }
      : undefined;
  if (decision.action === "link") {
    return {
      method: `evidence-auto-link:${decision.rule}`,
      candidatePersonId: decision.best.personId,
      candidateHandle: decision.best.handle,
      candidateDisplayName: decision.best.displayName,
      evaluatedAt: now.toISOString(),
      best: candidate(decision.best),
      runnerUp: candidate(decision.runnerUp),
    };
  }
  if (decision.action === "suggest") {
    return {
      method: "evidence-suggestion",
      candidatePersonId: decision.best.personId,
      candidateHandle: decision.best.handle,
      candidateDisplayName: decision.best.displayName,
      heldBecause: decision.heldBecause,
      evaluatedAt: now.toISOString(),
      best: candidate(decision.best),
      runnerUp: candidate(decision.runnerUp),
    };
  }
  return {
    method: "evidence-unresolved",
    heldBecause: decision.heldBecause,
    evaluatedAt: now.toISOString(),
    runnerUp: candidate(decision.runnerUp),
  };
}

/* ---------- Seat evidence from other sources' copies of a match ---------- */

export interface SeatMatch {
  readonly id: string;
  readonly sourceSlug: string;
  readonly playedOn: string;
  readonly scoreKey: string;
  readonly crossSourceFingerprint: string;
  readonly participants: readonly SeatParticipant[];
}

export interface SeatParticipant {
  readonly externalPersonId: string;
  /** The display name as the source wrote it. */
  readonly name: string;
  /** The frozen fingerprint form of the name. */
  readonly fingerprintName: string;
  readonly side: "A" | "B";
  readonly personId?: string;
}

const compatibleNames = (left: string, right: string) =>
  nameEvidence(left, right).bps > 0;

/**
 * The peer seat that is the subject's, when all four names line up across
 * the two copies (either side order) and the subject's own pairing is
 * unambiguous.
 */
function nameAlignedSeat(
  seat: SeatParticipant,
  match: SeatMatch,
  peer: SeatMatch,
): SeatParticipant | undefined {
  for (const flip of [false, true]) {
    const sideIn = (side: "A" | "B") =>
      flip ? (side === "A" ? "B" : "A") : side;
    let mine: SeatParticipant | undefined;
    let aligned = true;
    for (const side of ["A", "B"] as const) {
      const ours = match.participants.filter(
        (participant) => participant.side === side,
      );
      const theirs = peer.participants.filter(
        (participant) => participant.side === sideIn(side),
      );
      if (ours.length !== 2 || theirs.length !== 2) return undefined;
      const options = [
        [theirs[0]!, theirs[1]!],
        [theirs[1]!, theirs[0]!],
      ].filter(
        ([first, second]) =>
          compatibleNames(ours[0]!.name, first!.name) &&
          compatibleNames(ours[1]!.name, second!.name),
      );
      if (options.length === 0) {
        aligned = false;
        break;
      }
      if (side === seat.side) {
        const index = ours.indexOf(seat);
        const picks = new Set(options.map((option) => option[index]!));
        if (picks.size !== 1) return undefined;
        mine = [...picks][0];
      }
    }
    if (aligned) return mine;
  }
  return undefined;
}

/**
 * For each of the subject's matches, find another record of the same match
 * (another source, or a second copy in the same source) and read who sits in
 * the subject's seat there. Two records are the same match when they share
 * the day and the score and either the fingerprints collide (the seat has
 * the subject's name), at least two of the subject's three linked fellow
 * players sit on the right sides, or all four names line up.
 */
export function seatEvidence(input: {
  readonly subjectExternalPersonId: string;
  readonly subjectMatches: readonly SeatMatch[];
  readonly matchesByDayAndScore: ReadonlyMap<string, readonly SeatMatch[]>;
}): Map<string, number> {
  const seen = new Map<string, Set<string>>();
  const record = (personId: string | undefined, matchId: string) => {
    if (!personId) return;
    const matchIds = seen.get(personId) ?? new Set<string>();
    matchIds.add(matchId);
    seen.set(personId, matchIds);
  };
  for (const match of input.subjectMatches) {
    const seat = match.participants.find(
      (participant) =>
        participant.externalPersonId === input.subjectExternalPersonId,
    );
    if (!seat) continue;
    const others = match.participants.filter(
      (participant) => participant !== seat,
    );
    const peers =
      input.matchesByDayAndScore.get(`${match.playedOn}|${match.scoreKey}`) ??
      [];
    for (const peer of peers) {
      if (peer.id === match.id) continue;
      if (peer.crossSourceFingerprint === match.crossSourceFingerprint) {
        const named = peer.participants.filter(
          (participant) =>
            participant.fingerprintName === seat.fingerprintName &&
            participant.fingerprintName,
        );
        if (named.length === 1) {
          record(named[0]!.personId, match.id);
          continue;
        }
      }
      const byName = nameAlignedSeat(seat, match, peer);
      if (byName?.personId) {
        record(byName.personId, match.id);
        continue;
      }
      // Align by linked fellow players. The peer's sides may be swapped.
      for (const flip of [false, true]) {
        const sideIn = (side: "A" | "B") =>
          flip ? (side === "A" ? "B" : "A") : side;
        let agreeing = 0;
        for (const other of others) {
          if (!other.personId) continue;
          const found = peer.participants.find(
            (participant) => participant.personId === other.personId,
          );
          if (found && found.side === sideIn(other.side)) agreeing += 1;
          else if (found) agreeing = -10;
        }
        if (agreeing < 2) continue;
        const partner = others.find((other) => other.side === seat.side);
        const seatInPeer = peer.participants.filter(
          (participant) =>
            participant.side === sideIn(seat.side) &&
            (!partner?.personId || participant.personId !== partner.personId),
        );
        if (seatInPeer.length === 1) {
          record(seatInPeer[0]!.personId, match.id);
        }
        break;
      }
    }
  }
  return new Map(
    [...seen].map(([personId, matchIds]) => [personId, matchIds.size]),
  );
}

/** Linked partners per person (or external id) across a set of matches. */
export function partnerCounts<T extends string>(
  matches: readonly {
    readonly participants: readonly {
      readonly side: "A" | "B";
      readonly key?: T;
      readonly personId?: string;
    }[];
  }[],
): Map<T, Map<string, number>> {
  const result = new Map<T, Map<string, number>>();
  for (const match of matches) {
    for (const participant of match.participants) {
      if (!participant.key) continue;
      for (const partner of match.participants) {
        if (
          partner === participant ||
          partner.side !== participant.side ||
          !partner.personId
        ) {
          continue;
        }
        const counts = result.get(participant.key) ?? new Map<string, number>();
        counts.set(partner.personId, (counts.get(partner.personId) ?? 0) + 1);
        result.set(participant.key, counts);
      }
    }
  }
  return result;
}
