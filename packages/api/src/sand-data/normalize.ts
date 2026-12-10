import { createHash } from "node:crypto";
import type { ExternalMatchParticipant, ExternalMatchRecord } from "./types";

/**
 * Letters that Unicode decomposition does not reduce to ASCII. Without this
 * table "S\u00f8rum" became "s rum", "\u0141ukasz" became "ukasz" and a Cyrillic name
 * became empty, so the same player never matched across sources.
 */
const latinLetters: Readonly<Record<string, string>> = {
  ø: "o",
  æ: "ae",
  œ: "oe",
  ł: "l",
  ß: "ss",
  đ: "d",
  ð: "d",
  þ: "th",
  ı: "i",
  ħ: "h",
  ŧ: "t",
  ŀ: "l",
  ĸ: "k",
  ŋ: "n",
  ſ: "s",
  ə: "e",
};

/** Common transliteration (close to the passport / ICAO 9303 rendering). */
const cyrillicLetters: Readonly<Record<string, string>> = {
  а: "a",
  б: "b",
  в: "v",
  г: "g",
  ґ: "g",
  д: "d",
  е: "e",
  ё: "e",
  є: "ie",
  ж: "zh",
  з: "z",
  и: "i",
  і: "i",
  ї: "i",
  й: "i",
  к: "k",
  л: "l",
  м: "m",
  н: "n",
  о: "o",
  п: "p",
  р: "r",
  с: "s",
  т: "t",
  у: "u",
  ў: "u",
  ф: "f",
  х: "kh",
  ц: "ts",
  ч: "ch",
  ш: "sh",
  щ: "shch",
  ъ: "",
  ы: "y",
  ь: "",
  э: "e",
  ю: "iu",
  я: "ia",
};

const greekLetters: Readonly<Record<string, string>> = {
  α: "a",
  β: "v",
  γ: "g",
  δ: "d",
  ε: "e",
  ζ: "z",
  η: "i",
  θ: "th",
  ι: "i",
  κ: "k",
  λ: "l",
  μ: "m",
  ν: "n",
  ξ: "x",
  ο: "o",
  π: "p",
  ρ: "r",
  σ: "s",
  ς: "s",
  τ: "t",
  υ: "y",
  φ: "f",
  χ: "ch",
  ψ: "ps",
  ω: "o",
};

/** Lower-cased ASCII rendering of a name; letters outside the tables drop out later. */
export function transliterateName(value: string): string {
  let output = "";
  for (const character of value
    .normalize("NFKD")
    .replaceAll(/[\u0300-\u036f]/g, "")
    .toLowerCase()) {
    output +=
      latinLetters[character] ??
      cyrillicLetters[character] ??
      greekLetters[character] ??
      character;
  }
  return output;
}

/**
 * The form used to decide whether two names are the same person:
 * transliterated, lower case, single spaces. Returns "" when nothing usable
 * is left; every caller treats an empty name as no evidence, never a match.
 */
export function comparablePersonName(value: string): string {
  return transliterateName(value)
    .replaceAll(/[^a-z0-9]+/g, " ")
    .trim()
    .replaceAll(/\s+/g, " ");
}

/**
 * The stored key form of a name (no transliteration). It is part of stored
 * identifiers and fingerprints (world-ranking player ids, AVP and BVBInfo
 * event ids, cross-source match fingerprints, normalized_name), so it stays
 * frozen: changing it would turn existing rows into new ones. Compare names
 * with `comparablePersonName`.
 */
export function normalizePersonName(value: string): string {
  return value
    .normalize("NFKD")
    .replaceAll(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, " ")
    .trim()
    .replaceAll(/\s+/g, " ");
}

export function safeExternalHandle(
  sourceSlug: string,
  externalPersonId: string,
): string {
  const source = sourceSlug.replaceAll(/[^a-z0-9]+/g, "-").slice(0, 15);
  const external = externalPersonId
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/(^-|-$)/g, "")
    .slice(0, 24);
  const digest = hashValue(`${source}:${externalPersonId}`).slice(0, 7);
  return `${source}-${external || "player"}-${digest}`.slice(0, 48);
}

export function hashValue(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function participantKey(
  participants: readonly ExternalMatchParticipant[],
): string {
  return participants
    .map((participant) => normalizePersonName(participant.name))
    .filter(Boolean)
    .sort()
    .join("|");
}

/** Order-free set scores ("17-21,18-21"): the same result read from either side. */
export function scoreKey(sets: readonly { a: number; b: number }[]): string {
  return sets
    .map((set) => `${Math.min(set.a, set.b)}-${Math.max(set.a, set.b)}`)
    .sort()
    .join(",");
}

export function sourceMatchFingerprint(
  sourceSlug: string,
  match: ExternalMatchRecord,
): string {
  return hashValue(
    [
      sourceSlug,
      match.externalEventId ?? "",
      match.externalMatchId,
      match.playedAt?.slice(0, 10) ?? "",
      participantKey(match.participants),
      scoreKey(match.sets),
    ].join("::"),
  );
}

export function crossSourceMatchFingerprint(
  match: ExternalMatchRecord,
): string {
  return hashValue(
    [
      match.playedAt?.slice(0, 10) ?? "",
      participantKey(match.participants),
      scoreKey(match.sets),
    ].join("::"),
  );
}

export interface ParsedDateSpan {
  readonly start: string;
  readonly end?: string;
}

function isoDate(year: number, month: number, day: number): string | undefined {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return undefined;
  }
  return date.toISOString().slice(0, 10);
}

export function parseDateSpan(value: string): ParsedDateSpan | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const iso = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    const start = isoDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
    return start ? { start } : undefined;
  }
  const crossMonthRange = trimmed.match(
    /^(\d{1,2})\/(\d{1,2})\s*[-–—]\s*(\d{1,2})\/(\d{1,2})\/(\d{4})$/,
  );
  if (crossMonthRange) {
    const endYear = Number(crossMonthRange[5]);
    const startMonth = Number(crossMonthRange[1]);
    const endMonth = Number(crossMonthRange[3]);
    const start = isoDate(
      startMonth > endMonth ? endYear - 1 : endYear,
      startMonth,
      Number(crossMonthRange[2]),
    );
    const end = isoDate(endYear, endMonth, Number(crossMonthRange[4]));
    return start && end && start <= end ? { start, end } : undefined;
  }
  const sameMonthRange = trimmed.match(
    /^(\d{1,2})\/(\d{1,2})\s*[-–—]\s*(\d{1,2})\/(\d{4})$/,
  );
  if (sameMonthRange) {
    const year = Number(sameMonthRange[4]);
    const month = Number(sameMonthRange[1]);
    const start = isoDate(year, month, Number(sameMonthRange[2]));
    const end = isoDate(year, month, Number(sameMonthRange[3]));
    return start && end && start <= end ? { start, end } : undefined;
  }
  const us = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (us) {
    const start = isoDate(Number(us[3]), Number(us[1]), Number(us[2]));
    return start ? { start } : undefined;
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime())
    ? undefined
    : { start: parsed.toISOString().slice(0, 10) };
}

export function parseDate(value: string): string | undefined {
  return parseDateSpan(value)?.start;
}

export function matchMappingConfidence(input: {
  readonly externalIdMatched: boolean;
  readonly externalName: string;
  readonly candidateName: string;
}): number {
  if (input.externalIdMatched) return 10_000;
  const external = comparablePersonName(input.externalName);
  const candidate = comparablePersonName(input.candidateName);
  if (!external || !candidate) return 0;
  if (external === candidate) return 9_500;
  const externalParts = external.split(" ");
  const candidateParts = candidate.split(" ");
  // Volleyball World occasionally publishes a two-part name as
  // "Family, Given". Treat that exact reversal as the same identity without
  // weakening the normal surname/initial fallback below.
  if (
    externalParts.length === 2 &&
    candidateParts.length === 2 &&
    externalParts[0] === candidateParts[1] &&
    externalParts[1] === candidateParts[0]
  ) {
    return 9_500;
  }
  const externalLast = externalParts.at(-1);
  const candidateLast = candidateParts.at(-1);
  if (
    externalLast === candidateLast &&
    externalParts[0]?.[0] === candidateParts[0]?.[0]
  ) {
    return 7_000;
  }
  return externalLast === candidateLast ? 5_000 : 0;
}

/**
 * Two normalized names that plausibly belong to one person: the same last
 * name and a first name that agrees (equal, one a 3+ letter prefix of the
 * other such as "mike" and "michael", or the same initial when either is
 * only an initial). Evidence for a reviewer, never a reason to link.
 */
export function personNamesClose(left: string, right: string): boolean {
  const a = normalizePersonName(left).split(" ");
  const b = normalizePersonName(right).split(" ");
  if (a.length < 2 || b.length < 2) return false;
  if (a.at(-1) !== b.at(-1)) return false;
  const first = a[0]!;
  const other = b[0]!;
  if (first === other) return true;
  if (first.length === 1 || other.length === 1) return first[0] === other[0];
  const [short, long] =
    first.length <= other.length ? [first, other] : [other, first];
  return short.length >= 3 && long.startsWith(short);
}
