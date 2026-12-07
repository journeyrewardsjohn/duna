import { hashValue, normalizePersonName, parseDate } from "./normalize";
import { scrapeHtml, scrapeJson } from "./http";
import {
  SandDataUpstreamError,
  type ExternalMatchRecord,
  type ExternalPlayerRecord,
  type ProfessionalEventRecord,
  type SourceImportResult,
  type WorldRankingRecord,
} from "./types";

// bvbinfo.com does not serve HTTPS (port 443 times out as of 2026-12-07), so
// the origin stays plain HTTP. Switch this one constant if that ever changes.
const bvbInfoOrigin = "http://www.bvbinfo.com";
const volleyballLifeApi = "https://api-v8.volleyballlife.com";
const fivbBase = "https://fivb.12ndr.at";
const volleyballWorldApi =
  "https://en.volleyballworld.com/api/v1/worldranking/beachvolleyball";

export interface SourceImportProgress {
  readonly phase: string;
  readonly current: number;
  readonly total: number;
  readonly matchesFound: number;
  readonly profilesFound: number;
}

type SourceImportProgressHandler = (
  progress: SourceImportProgress,
) => void | Promise<void>;

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function records(value: unknown): readonly Record<string, unknown>[] {
  return Array.isArray(value) ? value.map(record) : [];
}

function stringValue(value: unknown): string {
  return typeof value === "string" || typeof value === "number"
    ? String(value).trim()
    : "";
}

function numberValue(value: unknown): number | undefined {
  const valueNumber =
    typeof value === "number" ? value : Number.parseFloat(stringValue(value));
  return Number.isFinite(valueNumber) ? valueNumber : undefined;
}

function stripHtml(value: string): string {
  return value
    .replaceAll(/<[^>]+>/g, " ")
    .replaceAll("&amp;", "&")
    .replaceAll("&nbsp;", " ")
    .replaceAll(/\s+/g, " ")
    .trim();
}

function pageCells(row: string): readonly string[] {
  return [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(
    (match) => match[1] ?? "",
  );
}

function compactFederationCode(value: string): string | undefined {
  const code = value.trim();
  return /^[A-Z]{2,3}$/.test(code) ? code : undefined;
}

export interface BvbInfoCareerSummary {
  readonly events?: number;
  readonly wins?: number;
  readonly secondPlaceFinishes?: number;
  readonly thirdPlaceFinishes?: number;
  readonly earningsMinor?: number;
  readonly earningsCurrency?: "USD";
}

function leadingInteger(value: string): number | undefined {
  const parsed = Number.parseInt(
    value.replaceAll(",", "").match(/\d+/)?.[0] ?? "",
    10,
  );
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function parseBvbInfoCareerSummary(html: string): BvbInfoCareerSummary {
  const overall = html.match(
    /<td[^>]*colspan="99"[^>]*>\s*<B>Overall<\/B>\s*<\/td>[\s\S]*?<tr[^>]*class="clsPlayerDataTotal"[^>]*>([\s\S]*?)<\/tr>/i,
  )?.[1];
  if (!overall) return {};
  const cells = pageCells(overall).map(stripHtml);
  const earningsMatch = (cells[10] ?? "").match(/\$?([\d,]+)(?:\.(\d{1,2}))?/);
  const earningsMinor = earningsMatch
    ? Number.parseInt(earningsMatch[1]!.replaceAll(",", ""), 10) * 100 +
      Number.parseInt((earningsMatch[2] ?? "0").padEnd(2, "0"), 10)
    : undefined;
  return {
    ...(leadingInteger(cells[2] ?? "") !== undefined
      ? { events: leadingInteger(cells[2] ?? "") }
      : {}),
    ...(leadingInteger(cells[3] ?? "") !== undefined
      ? { wins: leadingInteger(cells[3] ?? "") }
      : {}),
    ...(leadingInteger(cells[4] ?? "") !== undefined
      ? { secondPlaceFinishes: leadingInteger(cells[4] ?? "") }
      : {}),
    ...(leadingInteger(cells[5] ?? "") !== undefined
      ? { thirdPlaceFinishes: leadingInteger(cells[5] ?? "") }
      : {}),
    ...(earningsMinor !== undefined
      ? {
          earningsMinor,
          earningsCurrency: "USD" as const,
        }
      : {}),
  };
}

export function bvbInfoApplicationError(html: string): string | undefined {
  if (!/<h2>\s*Error!\s*<\/h2>/i.test(html)) return undefined;
  const summary = stripHtml(
    html.match(
      /<span[^>]*class=['"]clsErrorMsg['"][^>]*>([\s\S]*?)<\/span>/i,
    )?.[1] ?? "BVBInfo returned an application error.",
  );
  const description = stripHtml(
    html.match(/Error Description:\s*([^<\r\n]+)/i)?.[1] ?? "",
  );
  return [summary, description].filter(Boolean).join(" ");
}

export function discoverBvbInfoHistoryPages(html: string): readonly number[] {
  const pages = new Set<number>();
  for (const option of html.matchAll(
    /<option\s+value="(\d+)"[^>]*>\s*\d{4}\s*[-–]\s*\d{2,4}\s*<\/option>/gi,
  )) {
    const page = Number.parseInt(option[1] ?? "", 10);
    if (page > 1 && page <= 50) pages.add(page);
  }
  if (pages.size === 0) {
    for (const link of html.matchAll(
      /player\.asp\?ID=\d+(?:&amp;|&)Page=(\d+)/gi,
    )) {
      const page = Number.parseInt(link[1] ?? "", 10);
      if (page > 1 && page <= 50) pages.add(page);
    }
  }
  return [...pages].sort((left, right) => left - right);
}

/**
 * Stable BVBInfo match identity: the same match seen from any of the four
 * players' pages, before or after a score correction, gets the same id. It is
 * built from the season, tournament, date, round and the sorted player ids,
 * never from the score, the result letter or which side the page owner is on.
 */
export function bvbInfoMatchId(input: {
  readonly season: string;
  readonly tournamentName: string;
  readonly tournamentDate: string;
  readonly roundLabel: string;
  readonly playerIds: readonly string[];
}): string {
  return hashValue(
    [
      "bvbinfo-match-v2",
      input.season.trim(),
      normalizePersonName(input.tournamentName),
      input.tournamentDate.trim(),
      normalizePersonName(input.roundLabel),
      [...new Set(input.playerIds.map((id) => id.trim()))].sort().join("-"),
    ].join("|"),
  );
}

export async function importBvbInfoPlayer(
  playerId: string,
  onProgress?: SourceImportProgressHandler,
  options: {
    readonly incremental?: boolean;
    /** History pages that failed on the previous refresh; fetched first. */
    readonly retryPages?: readonly number[];
  } = {},
): Promise<SourceImportResult> {
  const numericId = Number.parseInt(playerId, 10);
  if (!Number.isInteger(numericId) || numericId < 1) {
    throw new SandDataUpstreamError(
      "bvbinfo",
      "not-found",
      "BVBInfo player ID must be a positive integer.",
    );
  }
  const requestedUrl = `${bvbInfoOrigin}/player.asp?ID=${numericId}&Page=1`;
  await onProgress?.({
    phase: "fetching-profile",
    current: 0,
    total: 3,
    matchesFound: 0,
    profilesFound: 0,
  });
  const first = await scrapeHtml("bvbinfo", requestedUrl, {
    timeoutMs: 90_000,
  });
  const pages = new Map<number, string>([[1, first.html]]);
  const applicationError = bvbInfoApplicationError(first.html);
  if (applicationError) {
    throw new SandDataUpstreamError(
      "bvbinfo",
      "invalid-response",
      applicationError,
    );
  }
  if (!options.incremental) {
    for (const page of discoverBvbInfoHistoryPages(first.html)) {
      pages.set(page, "");
    }
  }
  const retryPages = (options.retryPages ?? []).filter(
    (page) => Number.isInteger(page) && page > 1 && page <= 50,
  );
  for (const page of retryPages) {
    if (!pages.has(page)) pages.set(page, "");
  }
  await onProgress?.({
    phase: "profile-found",
    current: 1,
    total: pages.size,
    matchesFound: 0,
    profilesFound: 1,
  });
  const failedPages: number[] = [];
  const fetchOrder = [
    ...retryPages,
    ...[...pages.keys()].filter((page) => !retryPages.includes(page)),
  ];
  for (const page of new Set(fetchOrder)) {
    if (page === 1) continue;
    try {
      const pageResult = await scrapeHtml(
        "bvbinfo",
        `${bvbInfoOrigin}/player.asp?ID=${numericId}&Page=${page}`,
        { timeoutMs: 90_000 },
      );
      pages.set(page, pageResult.html);
    } catch {
      failedPages.push(page);
    }
    await onProgress?.({
      phase: "fetching-career-pages",
      current: [...pages.entries()].filter(([, html]) => Boolean(html)).length,
      total: pages.size,
      matchesFound: 0,
      profilesFound: 1,
    });
  }

  const profileHtml = first.html;
  const title =
    profileHtml.match(/<td\s+class="clsPlayerName">([^<]+)<\/td>/i)?.[1] ??
    profileHtml
      .match(/document\.title="([^"]+)"/)?.[1]
      ?.replace(/\s*:\s*Career.*$/i, "") ??
    `BVBInfo player ${numericId}`;
  const field = (label: string) =>
    profileHtml
      .match(
        new RegExp(
          `<td[^>]*class="clsPlayerDataLabel"[^>]*>${label}</td>\\s*<td[^>]*class="clsPlayerData"[^>]*>([^<]+)`,
          "i",
        ),
      )?.[1]
      ?.trim();
  const country = profileHtml
    .match(/<td\s+class="clsPlayerCountry"[^>]*>([^<&]+)/i)?.[1]
    ?.trim();
  const careerStats = parseBvbInfoCareerSummary(profileHtml);
  const avatarPath = profileHtml.match(
    new RegExp(`src="(images/photos/${numericId}\\.[a-z0-9]+)"`, "i"),
  )?.[1];
  const player: ExternalPlayerRecord = {
    externalPersonId: String(numericId),
    displayName: title.trim(),
    profileUrl: requestedUrl,
    hometown: field("Home Town") ?? field("Resides"),
    countryCode: country,
    birthDate: parseDate(field("Birth Date") ?? ""),
    avatarUrl: avatarPath ? `${bvbInfoOrigin}/${avatarPath}` : undefined,
    isProfessional: true,
    raw: {
      bvbinfoId: numericId,
      country,
      birthDate: field("Birth Date"),
      hometown: field("Home Town"),
      resides: field("Resides"),
      height: field("Height"),
      college: field("College"),
      careerStats,
    },
  };

  const players = new Map<string, ExternalPlayerRecord>([
    [player.externalPersonId, player],
  ]);
  const matches: ExternalMatchRecord[] = [];
  let parsedPages = 0;
  let resultRows = 0;
  let scorelessRows = 0;
  for (const html of pages.values()) {
    if (!html) continue;
    const seasonStart = html.indexOf("Season Summaries");
    if (seasonStart < 0) continue;
    const blocks = html
      .slice(seasonStart)
      .split(/<a\s+name="(\d{4})([^"]*)"><\/a>/i);
    for (let index = 1; index < blocks.length; index += 3) {
      const season = blocks[index] ?? "";
      const body = blocks[index + 2] ?? "";
      let tournament:
        | {
            name: string;
            date: string;
            partnerId?: string;
            partnerName: string;
          }
        | undefined;
      for (const row of body.split(/<tr(?:\s+[^>]*)?>/i)) {
        const tournamentLink = row.match(
          /<a\s+href="Tournament\.asp\?ID=(\d+)"[^>]*>([^<]+)<\/a>/i,
        );
        const dateCell = row.match(/<td\s+align="center">([^<]+)<\/td>/i);
        const linkedPlayers = [
          ...row.matchAll(
            /<a\s+href="player\.asp\?ID=(\d+)"[^>]*>([^<]+)<\/a>/gi,
          ),
        ];
        if (tournamentLink && dateCell) {
          tournament = {
            name: tournamentLink[2]?.trim() ?? "BVBInfo event",
            date:
              parseDate(`${dateCell[1]?.trim()}/${season}`) ??
              `${season}-01-01`,
            partnerId: linkedPlayers[0]?.[1],
            partnerName: linkedPlayers[0]?.[2]?.trim() ?? "Unknown partner",
          };
          if (tournament.partnerId) {
            players.set(tournament.partnerId, {
              externalPersonId: tournament.partnerId,
              displayName: tournament.partnerName,
              profileUrl: `${bvbInfoOrigin}/player.asp?ID=${tournament.partnerId}`,
              isProfessional: true,
              raw: {},
            });
          }
          continue;
        }
        const resultMatch = row.match(/([dlw])\.\s*<a/i);
        if (!tournament || !resultMatch) continue;
        resultRows += 1;
        const opponents = linkedPlayers.map((opponent) => ({
          externalPersonId: opponent[1] ?? "",
          name: opponent[2]?.trim() ?? "Unknown opponent",
        }));
        if (opponents.length < 2 || !tournament.partnerId) continue;
        for (const opponent of opponents) {
          if (!opponent.externalPersonId) continue;
          players.set(opponent.externalPersonId, {
            externalPersonId: opponent.externalPersonId,
            displayName: opponent.name,
            profileUrl: `${bvbInfoOrigin}/player.asp?ID=${opponent.externalPersonId}`,
            isProfessional: true,
            raw: {},
          });
        }
        const scoreText =
          row.match(
            /(?:\)|&nbsp;)\s*&nbsp;&nbsp;([\d\-,\s]+(?:\s*\(\d+:\d+\))?)/,
          )?.[1] ??
          row.match(
            /&nbsp;&nbsp;([\d\-,\s]+(?:\s*\(\d+:\d+\))?)\s*<\/td>/,
          )?.[1] ??
          "";
        const sets = [...scoreText.matchAll(/(\d+)-(\d+)/g)].map((score) => ({
          a: Number.parseInt(score[1] ?? "0", 10),
          b: Number.parseInt(score[2] ?? "0", 10),
        }));
        if (sets.length === 0) {
          scorelessRows += 1;
        }
        const roundLabel =
          row
            .match(/<td\s+align="right">([^<]+)<\/td>/i)?.[1]
            ?.trim()
            .replace(/:$/, "") ?? "";
        const externalMatchId = bvbInfoMatchId({
          season,
          tournamentName: tournament.name,
          tournamentDate: tournament.date,
          roundLabel,
          playerIds: [
            String(numericId),
            tournament.partnerId,
            ...opponents.map((opponent) => opponent.externalPersonId),
          ],
        });
        matches.push({
          externalMatchId,
          externalEventId: `${season}:${normalizePersonName(tournament.name)}`,
          sourceUrl: requestedUrl,
          title: tournament.name,
          roundLabel,
          location: tournament.name,
          genderCategory: undefined,
          playedAt: `${tournament.date}T12:00:00.000Z`,
          participants: [
            {
              externalPersonId: String(numericId),
              name: player.displayName,
              side: "A",
            },
            {
              externalPersonId: tournament.partnerId,
              name: tournament.partnerName,
              side: "A",
            },
            ...opponents.slice(0, 2).map((opponent) => ({
              ...opponent,
              side: "B" as const,
            })),
          ],
          sets,
          winnerSide: resultMatch[1]?.toLowerCase() === "l" ? "B" : "A",
          raw: {
            season,
            roundLabel,
            scoreText,
            scoreAvailable: sets.length > 0,
          },
        });
      }
    }
    parsedPages += 1;
    await onProgress?.({
      phase: "reading-match-history",
      current: parsedPages,
      total: pages.size,
      matchesFound: matches.length,
      profilesFound: players.size,
    });
  }
  const objectiveStatus = options.incremental
    ? failedPages.length === 0
      ? "met"
      : "partial"
    : failedPages.length === 0 &&
        matches.length > 0 &&
        matches.length === resultRows
      ? "met"
      : matches.length > 0
        ? "partial"
        : "degraded";
  players.set(String(numericId), {
    ...player,
    externalMatchCount: matches.length,
    raw: {
      ...player.raw,
      historyCoverage: {
        objective: options.incremental
          ? "current-player-history"
          : "complete-player-history",
        status: objectiveStatus,
        expectedPages: pages.size,
        fetchedPages: [...pages.values()].filter(Boolean).length,
        failedPages,
        resultRows,
        matches: matches.length,
        scorelessRows,
      },
    },
  });
  return {
    source: "bvbinfo",
    requestedUrl,
    players: [...players.values()],
    matches,
    checkpoint: {
      objective: options.incremental
        ? "current-player-history"
        : "complete-player-history",
      objectiveStatus,
      expectedPages: pages.size,
      fetchedPages: [...pages.values()].filter(Boolean).length,
      failedPages,
      careerEvents: careerStats.events,
      resultRows,
      matches: matches.length,
      scorelessRows,
      engine: first.engine,
    },
  };
}

export function selectVolleyballLifeDivisionData(
  hydratedValue: unknown,
  tournamentValue: unknown,
): Record<string, unknown> {
  const hydrated = record(hydratedValue);
  const tournamentDivision = record(tournamentValue);
  const hydratedHasCompetitionData =
    records(hydrated.teams).length > 0 || records(hydrated.days).length > 0;
  return hydratedHasCompetitionData ? hydrated : tournamentDivision;
}

function volleyballLifeGender(
  divisionName: string,
): ExternalMatchRecord["genderCategory"] {
  const normalized = divisionName.toLowerCase();
  if (normalized.includes("coed") || normalized.includes("mixed")) {
    return "coed";
  }
  if (normalized.includes("women") || normalized.includes("girls")) {
    return "women";
  }
  if (normalized.includes("men") || normalized.includes("boys")) return "men";
  return undefined;
}

function upsertVolleyballLifePlayer(
  players: Map<string, ExternalPlayerRecord>,
  value: unknown,
): ExternalPlayerRecord | undefined {
  const source = record(value);
  const externalPersonId =
    stringValue(source.playerProfileId) || stringValue(source.id);
  const displayName = stringValue(source.name);
  if (!externalPersonId || !displayName) return undefined;
  const existing = players.get(externalPersonId);
  const next: ExternalPlayerRecord = {
    ...existing,
    externalPersonId,
    displayName: existing?.displayName ?? displayName,
    profileUrl:
      existing?.profileUrl ??
      `https://volleyballlife.com/player/${externalPersonId}`,
    raw: { ...source, ...(existing?.raw ?? {}) },
  };
  players.set(externalPersonId, next);
  return next;
}

/**
 * VolleyballLife (VBL) public API.
 *
 * Match history comes from public GETs only (the old POST feeds now require a
 * login): profile -> tournaments[] -> GET /division/{tdId}/hydrate, where
 * `tdId` is the profile entry's tournament-division id. The hydrate document
 * carries `teams[]` plus `days[].flights[].pools[].matches[]` and
 * `days[].brackets[].matches[]` with per-game scores.
 *
 * VBL only hydrates match detail for live and recent divisions. For older
 * completed events the same call returns empty `days` and `teams` (the site
 * says "only hydrated for logged-in users"), so those events contribute
 * placements through the profile but no match rows.
 *
 * External match ids stay `{tournamentId}:{tournamentDivisionId}:{matchId}`,
 * the same shape the retired feed produced, so existing `imported_matches`
 * rows continue to match on upsert.
 */

/** A real browser identity: VBL's API answers 404 to non-browser User-Agents. */
export const volleyballLifeBrowserUserAgent =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export function volleyballLifeHeaders(
  playerId?: number,
): Readonly<Record<string, string>> {
  return {
    Accept: "application/json, text/plain, */*",
    "Accept-Language": "en-US,en;q=0.9",
    Origin: "https://volleyballlife.com",
    Referer: playerId
      ? `https://volleyballlife.com/player/${playerId}`
      : "https://volleyballlife.com/",
    "User-Agent": volleyballLifeBrowserUserAgent,
  };
}

const volleyballLifeMaxFutureMs = 366 * 24 * 60 * 60 * 1_000;
const volleyballLifeMinDate = Date.UTC(1990, 0, 1);

/**
 * Returns the date string when it is a plausible match date, otherwise
 * undefined. Dates more than about a year ahead (VBL has one stored in 2046)
 * are rejected and flagged so the caller can count and log them.
 */
export function volleyballLifePlayedAt(
  value: unknown,
  now: Date,
): { readonly value?: string; readonly rejected: boolean } {
  const text = stringValue(value);
  if (!text) return { rejected: false };
  const time = Date.parse(text);
  if (!Number.isFinite(time)) return { rejected: true };
  if (
    time > now.getTime() + volleyballLifeMaxFutureMs ||
    time < volleyballLifeMinDate
  ) {
    return { rejected: true };
  }
  return { value: text, rejected: false };
}

export interface VolleyballLifeDivisionParse {
  readonly players: readonly ExternalPlayerRecord[];
  readonly matches: readonly ExternalMatchRecord[];
  readonly rejectedDates: number;
  /** The division document had no teams or days (login-gated or not started). */
  readonly hasCompetitionData: boolean;
}

function volleyballLifeTeamPlayers(
  team: Record<string, unknown> | undefined,
): readonly Record<string, unknown>[] {
  return team
    ? records(team.players).filter(
        (player) => stringValue(player.playerProfileId) !== "",
      )
    : [];
}

function volleyballLifeSideTeamId(
  match: Record<string, unknown>,
  side: "home" | "away",
) {
  const direct = stringValue(record(match[`${side}Team`]).teamId);
  if (direct) return direct;
  const ids = Array.isArray(match[`${side}TeamIds`])
    ? (match[`${side}TeamIds`] as unknown[])
    : [];
  // Multi-team sides belong to 4-player formats, which are not beach doubles.
  return ids.length === 1 ? stringValue(ids[0]) : "";
}

function volleyballLifeDivisionMatchRows(
  division: Record<string, unknown>,
): readonly {
  readonly match: Record<string, unknown>;
  readonly day: Record<string, unknown>;
  readonly roundLabel: string;
}[] {
  const rows: {
    match: Record<string, unknown>;
    day: Record<string, unknown>;
    roundLabel: string;
  }[] = [];
  for (const day of records(division.days)) {
    const dayName = stringValue(day.name);
    for (const flight of records(day.flights)) {
      for (const pool of records(flight.pools)) {
        const poolName = stringValue(pool.name);
        for (const match of records(pool.matches)) {
          rows.push({
            match,
            day,
            roundLabel: poolName
              ? `${dayName || "Pool"} ${poolName}`.trim()
              : dayName,
          });
        }
      }
    }
    for (const bracket of records(day.brackets)) {
      const bracketName = stringValue(bracket.name);
      for (const match of [
        ...records(bracket.matches),
        ...records(bracket.placeMatches),
      ]) {
        const round = stringValue(match.round);
        const side = match.isWinners === false ? "Losers" : "Winners";
        rows.push({
          match,
          day,
          roundLabel: [
            bracketName || dayName || "Bracket",
            round && round !== "0" ? `${side} round ${round}` : "",
          ]
            .filter(Boolean)
            .join(" "),
        });
      }
    }
  }
  return rows;
}

/** Parses one hydrated division into the target player's doubles matches. */
export function parseVolleyballLifeDivisionMatches(input: {
  readonly playerId: number;
  readonly entry: Record<string, unknown>;
  readonly division: Record<string, unknown>;
  readonly seedPlayer: ExternalPlayerRecord;
  readonly now: Date;
}): VolleyballLifeDivisionParse {
  const targetId = String(input.playerId);
  const tournamentId = stringValue(input.entry.id);
  const divisionId =
    stringValue(input.entry.tdId) || stringValue(input.division.id);
  const teams = new Map(
    records(input.division.teams).map((team) => [stringValue(team.id), team]),
  );
  const hasCompetitionData =
    teams.size > 0 || records(input.division.days).length > 0;
  const players = new Map<string, ExternalPlayerRecord>([
    [targetId, input.seedPlayer],
  ]);
  const matches = new Map<string, ExternalMatchRecord>();
  let rejectedDates = 0;
  if (!tournamentId || !hasCompetitionData) {
    return {
      players: [...players.values()],
      matches: [],
      rejectedDates,
      hasCompetitionData,
    };
  }

  const targetTeam =
    teams.get(stringValue(input.entry.teamId)) ??
    [...teams.values()].find((team) =>
      volleyballLifeTeamPlayers(team).some(
        (player) => stringValue(player.playerProfileId) === targetId,
      ),
    );
  const targetTeamId = stringValue(targetTeam?.id);
  const targetTeamPlayers = volleyballLifeTeamPlayers(targetTeam);
  const partner = targetTeamPlayers.find(
    (player) => stringValue(player.playerProfileId) !== targetId,
  );
  // Sand Rating's canonical competition surface is beach doubles.
  if (!targetTeamId || targetTeamPlayers.length !== 2 || !partner) {
    return {
      players: [...players.values()],
      matches: [],
      rejectedDates,
      hasCompetitionData,
    };
  }

  const title =
    stringValue(input.entry.tournament) || "VolleyballLife tournament";
  const divisionName =
    stringValue(input.entry.division) ||
    [
      stringValue(record(input.division.gender).name),
      stringValue(record(input.division.division).name),
    ]
      .filter(Boolean)
      .join(" ");

  for (const { match, day, roundLabel } of volleyballLifeDivisionMatchRows(
    input.division,
  )) {
    const matchId = stringValue(match.id);
    // Byes and unfilled bracket slots carry id 0 and no opponents.
    if (!matchId || matchId === "0") continue;
    const homeId = volleyballLifeSideTeamId(match, "home");
    const awayId = volleyballLifeSideTeamId(match, "away");
    if (homeId !== targetTeamId && awayId !== targetTeamId) continue;
    const targetIsHome = homeId === targetTeamId;
    const opponentTeam = teams.get(targetIsHome ? awayId : homeId);
    const opponentPlayers = volleyballLifeTeamPlayers(opponentTeam);
    if (opponentPlayers.length !== 2) continue;
    const sets = records(match.games)
      .map((game) => {
        const home = numberValue(game.home) ?? 0;
        const away = numberValue(game.away) ?? 0;
        return targetIsHome ? { a: home, b: away } : { a: away, b: home };
      })
      .filter((set) => set.a > 0 || set.b > 0);
    // An unscored pairing is a schedule slot, not a played match.
    if (sets.length === 0) continue;
    const winsA = sets.filter((set) => set.a > set.b).length;
    const winsB = sets.filter((set) => set.b > set.a).length;

    const record2 = (value: Record<string, unknown>) =>
      upsertVolleyballLifePlayer(players, value);
    const target = record2({
      playerProfileId: targetId,
      name: input.seedPlayer.displayName,
    });
    const mate = record2(partner);
    const opponents = opponentPlayers.flatMap((player) => {
      const next = record2(player);
      return next ? [next] : [];
    });
    if (!target || !mate || opponents.length !== 2) continue;

    let playedAt = volleyballLifePlayedAt(match.startTime, input.now);
    if (playedAt.rejected) rejectedDates += 1;
    if (!playedAt.value) {
      const dayDate = volleyballLifePlayedAt(day.date, input.now);
      if (dayDate.rejected) rejectedDates += 1;
      playedAt = dayDate;
    }
    if (!playedAt.value) {
      const entryDate = volleyballLifePlayedAt(input.entry.date, input.now);
      if (entryDate.rejected) rejectedDates += 1;
      playedAt = entryDate;
    }

    const externalMatchId = `${tournamentId}:${divisionId || "division"}:${matchId}`;
    matches.set(externalMatchId, {
      externalMatchId,
      externalEventId: tournamentId,
      sourceUrl: `https://volleyballlife.com/event/${tournamentId}`,
      title,
      roundLabel,
      genderCategory: volleyballLifeGender(divisionName),
      playedAt: playedAt.value,
      participants: [
        {
          externalPersonId: target.externalPersonId,
          name: target.displayName,
          side: "A",
        },
        {
          externalPersonId: mate.externalPersonId,
          name: mate.displayName,
          side: "A",
        },
        ...opponents.map((opponent) => ({
          externalPersonId: opponent.externalPersonId,
          name: opponent.displayName,
          side: "B" as const,
        })),
      ],
      sets,
      winnerSide:
        winsA === winsB ? undefined : winsA > winsB ? ("A" as const) : "B",
      raw: {
        tournamentId,
        divisionId,
        divisionName,
        teamId: targetTeamId,
        match: {
          id: match.id,
          number: match.number,
          round: match.round,
          isWinners: match.isWinners,
          poolId: match.poolId,
          bracketId: match.bracketId,
          court: match.court,
          startTime: match.startTime,
          forfeit: match.forfeit,
          games: match.games,
        },
      },
    });
  }

  return {
    players: [...players.values()],
    matches: [...matches.values()],
    rejectedDates,
    hasCompetitionData,
  };
}

function volleyballLifeFinishProfile(
  value: unknown,
  playerId: number,
): Record<string, unknown> {
  const payload = record(value);
  return (
    records(payload.players).find(
      (player) => numberValue(player.id) === playerId,
    ) ?? payload
  );
}

/**
 * Merges tournament references from the profile and the finishes document.
 * Later sources win field by field, so pass the profile last: only it carries
 * `tdId`, the tournament-division id the hydrate endpoint needs.
 */
export function distinctVolleyballLifeTournaments(
  ...values: readonly unknown[]
): readonly Record<string, unknown>[] {
  const tournaments = new Map<string, Record<string, unknown>>();
  for (const value of values) {
    for (const tournament of records(record(value).tournaments)) {
      const id = stringValue(tournament.id);
      if (!id) continue;
      const key = [
        id,
        stringValue(tournament.teamId),
        stringValue(tournament.division),
      ].join(":");
      tournaments.set(key, { ...tournaments.get(key), ...tournament });
    }
  }
  return [...tournaments.values()];
}

/** Newest first. The profile list is not guaranteed to be ordered. */
export function sortVolleyballLifeTournamentsNewestFirst(
  tournaments: readonly Record<string, unknown>[],
): readonly Record<string, unknown>[] {
  const time = (tournament: Record<string, unknown>) => {
    const parsed = Date.parse(stringValue(tournament.date));
    return Number.isFinite(parsed) ? parsed : Number.NEGATIVE_INFINITY;
  };
  return [...tournaments].sort(
    (a, b) =>
      time(b) - time(a) || (numberValue(b.id) ?? 0) - (numberValue(a.id) ?? 0),
  );
}

interface VolleyballLifeRequestLog {
  requests: number;
  readonly failures: { readonly url: string; readonly message: string }[];
}

async function volleyballLifeGet(
  url: string,
  headers: Readonly<Record<string, string>>,
  log: VolleyballLifeRequestLog,
): Promise<unknown | undefined> {
  log.requests += 1;
  try {
    // scrapeJson tries a direct browser-header GET first and then Firecrawl;
    // data obtained either way counts as a successful pull.
    return await scrapeJson<unknown>("volleyball-life", url, { headers });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log.failures.push({ url, message: message.slice(0, 500) });
    console.warn(
      `[sand-data] VolleyballLife request failed: ${url}: ${message}`,
    );
    return undefined;
  }
}

export async function importVolleyballLifePlayer(
  playerId: string,
  onProgress?: SourceImportProgressHandler,
  options: { readonly incremental?: boolean; readonly now?: Date } = {},
): Promise<SourceImportResult> {
  const numericId = Number.parseInt(playerId, 10);
  if (!Number.isInteger(numericId) || numericId < 1) {
    throw new SandDataUpstreamError(
      "volleyball-life",
      "not-found",
      "VolleyballLife player ID must be a positive integer.",
    );
  }
  const now = options.now ?? new Date();
  const apiProfileUrl = `${volleyballLifeApi}/playerprofile/${numericId}`;
  const requestedUrl = `https://volleyballlife.com/player/${numericId}`;
  const headers = volleyballLifeHeaders(numericId);
  const log: VolleyballLifeRequestLog = { requests: 0, failures: [] };
  const endpointFallbacks: string[] = [];
  await onProgress?.({
    phase: "fetching-profile",
    current: 0,
    total: 3,
    matchesFound: 0,
    profilesFound: 0,
  });
  let profile = record(await volleyballLifeGet(apiProfileUrl, headers, log));
  await onProgress?.({
    phase: "fetching-finishes",
    current: 1,
    total: 3,
    matchesFound: 0,
    profilesFound: Object.keys(profile).length > 0 ? 1 : 0,
  });
  const finishesRaw = await volleyballLifeGet(
    `${apiProfileUrl}/finishes`,
    headers,
    log,
  );
  if (Object.keys(profile).length === 0) {
    endpointFallbacks.push("profile-from-finishes");
  }
  if (finishesRaw === undefined) endpointFallbacks.push("finishes-unavailable");
  if (Object.keys(profile).length === 0 && finishesRaw === undefined) {
    throw new SandDataUpstreamError(
      "volleyball-life",
      "unavailable",
      `VolleyballLife profile and finishes were unavailable: ${log.failures
        .map((failure) => failure.message)
        .join("; ")}`,
    );
  }
  const finishes = volleyballLifeFinishProfile(finishesRaw, numericId);
  if (Object.keys(profile).length === 0) profile = finishes;
  const displayName =
    [stringValue(profile.firstName), stringValue(profile.lastName)]
      .filter(Boolean)
      .join(" ") ||
    stringValue(profile.name) ||
    stringValue(finishes.name) ||
    `VolleyballLife player ${numericId}`;
  const hometown =
    [stringValue(profile.city), stringValue(profile.state)]
      .filter(Boolean)
      .join(", ") || stringValue(finishes.cityState);

  await onProgress?.({
    phase: "checking-rating",
    current: 2,
    total: 3,
    matchesFound: 0,
    profilesFound: 1,
  });
  const truVolleyRaw = await volleyballLifeGet(
    `${apiProfileUrl}/truvolley`,
    headers,
    log,
  );
  const truVolley = record(truVolleyRaw);
  if (truVolleyRaw === undefined)
    endpointFallbacks.push("truvolley-unavailable");
  const truVolleyInner =
    record(truVolley.truVolley).rating !== undefined
      ? record(truVolley.truVolley)
      : record(truVolley.truvolley).rating !== undefined
        ? record(truVolley.truvolley)
        : record(truVolley.profile).rating !== undefined
          ? record(truVolley.profile)
          : truVolley;
  const externalMatchCount =
    numberValue(truVolleyInner.matches) ??
    numberValue(truVolleyInner.matchesPlayed);
  const seedPlayer: ExternalPlayerRecord = {
    externalPersonId: String(numericId),
    displayName,
    profileUrl: requestedUrl,
    hometown: hometown || undefined,
    birthDate: parseDate(stringValue(profile.dob)),
    avatarUrl: stringValue(profile.pic) || undefined,
    genderCategory:
      typeof profile.male === "boolean"
        ? profile.male
          ? "men"
          : "women"
        : undefined,
    isProfessional: true,
    externalRating:
      numberValue(truVolleyInner.truVolley) ??
      numberValue(truVolleyInner.truvolley) ??
      numberValue(truVolleyInner.rating) ??
      numberValue(truVolleyInner.score) ??
      numberValue(truVolleyInner.currentRating),
    externalRatingConfidence:
      numberValue(truVolleyInner.confidence) ??
      numberValue(truVolleyInner.reliability),
    externalMatchCount,
    raw: {
      ...profile,
      finishes,
      truVolley,
      apiProfileUrl,
    },
  };

  const tournamentFinishes = sortVolleyballLifeTournamentsNewestFirst(
    distinctVolleyballLifeTournaments(finishes, profile),
  );
  // Routine profile refreshes inspect the newest tournaments only. A full
  // connection import still preserves the complete historical pull.
  const inspected = options.incremental
    ? tournamentFinishes.slice(0, 12)
    : tournamentFinishes;
  await onProgress?.({
    phase: "profile-found",
    current: 0,
    total: inspected.length,
    matchesFound: 0,
    profilesFound: 1,
  });

  const players = new Map<string, ExternalPlayerRecord>([
    [String(numericId), seedPlayer],
  ]);
  const matches = new Map<string, ExternalMatchRecord>();
  const failedTournamentIds: number[] = [];
  const gatedTournamentIds: number[] = [];
  const matchBearingTournaments = new Set<string>();
  let hydratedTournaments = 0;
  let rejectedDates = 0;
  let skippedWithoutDivision = 0;

  for (const [index, entry] of inspected.entries()) {
    const tournamentId = numberValue(entry.id);
    let divisionId = numberValue(entry.tdId);
    if (tournamentId === undefined) continue;
    let embeddedDivision: Record<string, unknown> | undefined;
    if (divisionId === undefined) {
      // The finishes document has no tournament-division id. Resolve it from
      // the public event by team membership, then by division name.
      const tournament = record(
        await volleyballLifeGet(
          `${volleyballLifeApi}/tournament/${tournamentId}`,
          headers,
          log,
        ),
      );
      const divisions = records(tournament.divisions);
      embeddedDivision =
        divisions.find((division) =>
          records(division.teams).some(
            (team) => stringValue(team.id) === stringValue(entry.teamId),
          ),
        ) ??
        divisions.find(
          (division) =>
            `${stringValue(record(division.gender).name)} ${stringValue(record(division.division).name)}`.trim() ===
            stringValue(entry.division),
        );
      divisionId = numberValue(embeddedDivision?.id);
      if (divisionId === undefined) {
        skippedWithoutDivision += 1;
        if (Object.keys(tournament).length === 0) {
          failedTournamentIds.push(tournamentId);
        }
        continue;
      }
    }
    const hydrated = await volleyballLifeGet(
      `${volleyballLifeApi}/division/${divisionId}/hydrate`,
      headers,
      log,
    );
    if (hydrated === undefined) {
      failedTournamentIds.push(tournamentId);
    } else {
      hydratedTournaments += 1;
      const parsed = parseVolleyballLifeDivisionMatches({
        playerId: numericId,
        entry: { ...entry, tdId: divisionId },
        division: selectVolleyballLifeDivisionData(hydrated, embeddedDivision),
        seedPlayer,
        now,
      });
      rejectedDates += parsed.rejectedDates;
      if (!parsed.hasCompetitionData) gatedTournamentIds.push(tournamentId);
      for (const player of parsed.players) {
        const existing = players.get(player.externalPersonId);
        players.set(player.externalPersonId, {
          ...existing,
          ...player,
          raw: { ...player.raw, ...(existing?.raw ?? {}) },
        });
      }
      for (const match of parsed.matches) {
        matches.set(match.externalMatchId, match);
        if (match.externalEventId) {
          matchBearingTournaments.add(match.externalEventId);
        }
      }
    }
    await onProgress?.({
      phase: "fetching-match-history",
      current: index + 1,
      total: inspected.length,
      matchesFound: matches.size,
      profilesFound: players.size,
    });
  }
  if (rejectedDates > 0) {
    console.warn(
      `[sand-data] VolleyballLife player ${numericId}: ${rejectedDates} match dates were more than a year ahead or invalid and were replaced by the event day or dropped.`,
    );
  }

  const allFailed =
    inspected.length > 0 &&
    hydratedTournaments === 0 &&
    failedTournamentIds.length > 0;
  // "partial" is reserved for requests that actually failed. Events whose
  // match detail VBL no longer publishes are counted separately in
  // gatedTournaments and do not downgrade the run.
  const objectiveStatus = allFailed
    ? "degraded"
    : log.failures.length > 0
      ? "partial"
      : "met";
  const matchList = [...matches.values()];
  const playerList = [...players.values()].map((player) =>
    player.externalPersonId === String(numericId)
      ? {
          ...player,
          externalMatchCount,
          raw: {
            ...player.raw,
            finishes: { ...finishes, tournaments: tournamentFinishes },
            historyCoverage: {
              objective: options.incremental
                ? "current-player-history"
                : "complete-player-history",
              status: objectiveStatus,
              tournamentFinishes: tournamentFinishes.length,
              requestedTournamentFinishes: inspected.length,
              hydratedTournaments,
              gatedTournaments: gatedTournamentIds.length,
              matchBearingTournaments: matchBearingTournaments.size,
              parsedMatches: matchList.length,
              expectedMatches: externalMatchCount,
              failedTournamentIds,
              failedRequests: log.failures.length,
            },
          },
        }
      : player,
  );
  await onProgress?.({
    phase: "reading-match-history",
    current: inspected.length,
    total: inspected.length,
    matchesFound: matchList.length,
    profilesFound: playerList.length,
  });
  return {
    source: "volleyball-life",
    requestedUrl,
    players: playerList,
    matches: matchList,
    checkpoint: {
      objective: options.incremental
        ? "current-player-history"
        : "complete-player-history",
      objectiveStatus,
      tournaments: inspected.length,
      hydratedTournaments,
      gatedTournaments: gatedTournamentIds.length,
      matchBearingTournaments: matchBearingTournaments.size,
      matches: matchList.length,
      expectedMatches: externalMatchCount,
      endpointFallbacks,
      failedTournamentIds,
      skippedWithoutDivision,
      requests: log.requests,
      failedRequests: log.failures.length,
      failureSamples: log.failures.slice(0, 5),
      rejectedDates,
      truVolley: Object.keys(truVolley).length > 0,
    },
  };
}

function fivbUnavailable(html: string): boolean {
  return (
    html.includes("One moment, please") ||
    html.includes("Please wait while your request is being verified")
  );
}

function fivbSection(html: string, id: string): string {
  const start = html.indexOf(`id="${id}"`);
  if (start < 0) return "";
  const nextHeading = html.indexOf("<h4", start + 10);
  const nextBreak = html.indexOf("<br><h", start + 10);
  return html.slice(
    start,
    [nextHeading, nextBreak, html.length]
      .filter((candidate) => candidate > start)
      .sort((a, b) => a - b)[0],
  );
}

function fivbTeam(cell: string): {
  readonly players: readonly ExternalPlayerRecord[];
  readonly countryCode?: string;
} {
  const linked = [
    ...cell.matchAll(/<a href="[^"]*player_id=(\d+)[^"]*">([^<]+)<\/a>/gi),
  ];
  const countryCode = stripHtml(cell).match(
    /([A-Z]{3})(?:\s*\[\d+\])?\s*$/,
  )?.[1];
  return {
    players: linked.slice(0, 2).map((entry) => ({
      externalPersonId: entry[1] ?? "",
      displayName: entry[2]?.trim() ?? "Unknown player",
      profileUrl: `${fivbBase}/player?player_id=${entry[1]}`,
      countryCode,
      isProfessional: true,
      raw: {},
    })),
    countryCode,
  };
}

export interface FivbTeamEntry {
  readonly externalTeamId: string;
  readonly list: "main-draw" | "qualification" | "reserve" | "withdrawn";
  readonly label: string;
  readonly seed?: number;
  readonly entryPoints?: number;
  readonly entryTechnicalPoints?: number;
  readonly seedPoints?: number;
  readonly seedTechnicalPoints?: number;
  readonly countryCode?: string;
  readonly entryTag?: string;
  readonly players: readonly {
    readonly externalPersonId: string;
    readonly displayName: string;
  }[];
}

function parseFivbTeamEntrySection(
  html: string,
  list: FivbTeamEntry["list"],
): readonly FivbTeamEntry[] {
  const entries: FivbTeamEntry[] = [];
  for (const rowMatch of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const rowCells = pageCells(rowMatch[1] ?? "");
    const withdrawn = list === "withdrawn";
    if (rowCells.length < (withdrawn ? 6 : 10)) continue;
    const playerCells = withdrawn
      ? [rowCells[3] ?? "", rowCells[4] ?? ""]
      : [rowCells[5] ?? "", rowCells[6] ?? ""];
    const players = playerCells.flatMap((cell) => {
      const link = cell.match(
        /<a[^>]*href="[^"]*player_id=(\d+)[^"]*"[^>]*>([^<]+)<\/a>/i,
      );
      const displayName = stripHtml(link?.[2] ?? cell);
      return displayName
        ? [
            {
              externalPersonId:
                link?.[1] ??
                hashValue(
                  `${list}:${normalizePersonName(displayName)}:${entries.length}`,
                ),
              displayName,
            },
          ]
        : [];
    });
    if (players.length < 2) continue;
    const label = stripHtml(
      rowCells[withdrawn ? 2 : 3] ??
        players.map((player) => player.displayName).join("/"),
    );
    const countryCode = compactFederationCode(
      stripHtml(rowCells[withdrawn ? 5 : 7] ?? ""),
    );
    const seed = withdrawn
      ? undefined
      : numberValue(stripHtml(rowCells[2] ?? ""));
    entries.push({
      externalTeamId:
        players
          .map((player) => player.externalPersonId)
          .sort()
          .join(":") || hashValue(`${list}:${label}`),
      list,
      label: label || players.map((player) => player.displayName).join(" / "),
      ...(seed !== undefined ? { seed: Math.floor(seed) } : {}),
      ...(numberValue(stripHtml(rowCells[0] ?? "")) !== undefined
        ? { entryPoints: numberValue(stripHtml(rowCells[0] ?? "")) }
        : {}),
      ...(numberValue(stripHtml(rowCells[1] ?? "")) !== undefined
        ? {
            entryTechnicalPoints: numberValue(stripHtml(rowCells[1] ?? "")),
          }
        : {}),
      ...(!withdrawn && numberValue(stripHtml(rowCells[9] ?? "")) !== undefined
        ? { seedPoints: numberValue(stripHtml(rowCells[9] ?? "")) }
        : {}),
      ...(!withdrawn && numberValue(stripHtml(rowCells[10] ?? "")) !== undefined
        ? {
            seedTechnicalPoints: numberValue(stripHtml(rowCells[10] ?? "")),
          }
        : {}),
      ...(countryCode ? { countryCode } : {}),
      ...(stripHtml(rowCells[withdrawn ? 6 : 4] ?? "")
        ? { entryTag: stripHtml(rowCells[withdrawn ? 6 : 4] ?? "") }
        : {}),
      players,
    });
  }
  return entries;
}

export function parseFivbTeamEntries(html: string): readonly FivbTeamEntry[] {
  return [
    ...parseFivbTeamEntrySection(fivbSection(html, "teams_md"), "main-draw"),
    ...parseFivbTeamEntrySection(
      fivbSection(html, "teams_qu"),
      "qualification",
    ),
    ...parseFivbTeamEntrySection(fivbSection(html, "teams_res"), "reserve"),
    ...parseFivbTeamEntrySection(fivbSection(html, "teams_with"), "withdrawn"),
  ];
}

export function parseFivbPagePlayers(
  html: string,
): readonly ExternalPlayerRecord[] {
  const players = new Map<string, ExternalPlayerRecord>();
  for (const match of html.matchAll(
    /<a[^>]*href="[^"]*player_id=(\d+)[^"]*"[^>]*>([^<]+)<\/a>/gi,
  )) {
    const externalPersonId = match[1] ?? "";
    const displayName = stripHtml(match[2] ?? "");
    if (!externalPersonId || !displayName) continue;
    const existing = players.get(externalPersonId);
    const existingScore = existing
      ? existing.displayName.length +
        (existing.displayName.includes(" ") ? 100 : 0)
      : -1;
    const nextScore =
      displayName.length + (displayName.includes(" ") ? 100 : 0);
    if (!existing || nextScore > existingScore) {
      players.set(externalPersonId, {
        externalPersonId,
        displayName,
        profileUrl: `${fivbBase}/player?player_id=${externalPersonId}`,
        isProfessional: true,
        raw: {},
      });
    }
  }
  return [...players.values()];
}

export function parseFivbMatchRows(
  html: string,
  eventId: string,
  title: string,
  year: string,
  genderCategory: "men" | "women",
  phase: "main-draw" | "qualification",
): {
  readonly players: readonly ExternalPlayerRecord[];
  readonly matches: readonly ExternalMatchRecord[];
} {
  const players = new Map<string, ExternalPlayerRecord>();
  const matches: ExternalMatchRecord[] = [];
  let roundLabel = "";
  for (const rowMatch of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = pageCells(rowMatch[1] ?? "");
    if (cells.length === 1) {
      roundLabel = stripHtml(cells[0] ?? "") || roundLabel;
      continue;
    }
    if (cells.length < 7) continue;
    const matchNumber = Number.parseInt(stripHtml(cells[0] ?? ""), 10);
    if (!Number.isInteger(matchNumber)) continue;
    const teamA = fivbTeam(cells[4] ?? "");
    const teamB = fivbTeam(cells[5] ?? "");
    if (teamA.players.length < 2 || teamB.players.length < 2) continue;
    for (const player of [...teamA.players, ...teamB.players]) {
      players.set(player.externalPersonId, player);
    }
    const scoreText = stripHtml(cells[6] ?? "");
    const scoreGroup = scoreText.match(/\(([^)]+)\)/)?.[1] ?? scoreText;
    const sets = [...scoreGroup.matchAll(/(\d+)-(\d+)/g)].map((set) => ({
      a: Number.parseInt(set[1] ?? "0", 10),
      b: Number.parseInt(set[2] ?? "0", 10),
    }));
    const dateText = stripHtml(cells[1] ?? "");
    const dateMatch = dateText.match(/(\d+)-([A-Za-z]+)/);
    const monthByName: Readonly<Record<string, string>> = {
      Jan: "01",
      Feb: "02",
      Mar: "03",
      Apr: "04",
      May: "05",
      Jun: "06",
      Jul: "07",
      Aug: "08",
      Sep: "09",
      Oct: "10",
      Nov: "11",
      Dec: "12",
    };
    const date =
      dateMatch && monthByName[dateMatch[2] ?? ""]
        ? `${year}-${monthByName[dateMatch[2] ?? ""]}-${(dateMatch[1] ?? "1").padStart(2, "0")}`
        : undefined;
    const aBold = (cells[4] ?? "").includes("<b>");
    const bBold = (cells[5] ?? "").includes("<b>");
    const setWinsA = sets.filter((set) => set.a > set.b).length;
    const setWinsB = sets.filter((set) => set.b > set.a).length;
    const winnerSide =
      aBold || setWinsA > setWinsB
        ? "A"
        : bBold || setWinsB > setWinsA
          ? "B"
          : undefined;
    matches.push({
      externalMatchId: `${eventId}:${phase}:${matchNumber}`,
      externalEventId: eventId,
      sourceUrl: `${fivbBase}/scripts/tournament.php?tcode=${eventId}`,
      title,
      roundLabel,
      location: title,
      genderCategory,
      playedAt: date ? `${date}T12:00:00.000Z` : undefined,
      participants: [
        ...teamA.players.map((player) => ({
          externalPersonId: player.externalPersonId,
          name: player.displayName,
          side: "A" as const,
        })),
        ...teamB.players.map((player) => ({
          externalPersonId: player.externalPersonId,
          name: player.displayName,
          side: "B" as const,
        })),
      ],
      sets,
      winnerSide,
      raw: {
        matchNumber,
        phase,
        time: stripHtml(cells[2] ?? ""),
        court: stripHtml(cells[3] ?? ""),
        score: scoreText,
      },
    });
  }
  return { players: [...players.values()], matches };
}

export async function importFivbTournament(
  urlOrTcode: string,
): Promise<SourceImportResult> {
  const tcode =
    urlOrTcode.match(/[?&]tcode=([A-Z0-9]+)/i)?.[1] ??
    urlOrTcode.trim().toUpperCase();
  if (!/^[A-Z0-9]+$/.test(tcode)) {
    throw new SandDataUpstreamError(
      "fivb-12ndr",
      "not-found",
      "Use a valid fivb.12ndr tournament URL or tcode.",
    );
  }
  const requestedUrl = `${fivbBase}/scripts/tournament.php?tcode=${tcode}`;
  const { html, engine } = await scrapeHtml("fivb-12ndr", requestedUrl, {
    waitForMs: 2_500,
    timeoutMs: 90_000,
    proxy: "auto",
  });
  if (fivbUnavailable(html)) {
    throw new SandDataUpstreamError(
      "fivb-12ndr",
      "blocked",
      "FIVB returned its anti-bot interstitial; stored event state was not changed.",
    );
  }
  const titleMatch = html.match(/<h3[^>]*>([^<]+)\s*\(([^)]+)\)<\/h3>/i);
  if (!titleMatch) {
    throw new SandDataUpstreamError(
      "fivb-12ndr",
      "invalid-response",
      "The FIVB page no longer matched the documented tournament structure.",
    );
  }
  const title = titleMatch[1]?.trim() ?? tcode;
  const dateParts = titleMatch[2]?.match(
    /(\d{2})\.(\d{2})\.\s*-\s*(\d{2})\.(\d{2})\.(\d{4})/,
  );
  const year = dateParts?.[5] ?? String(new Date().getUTCFullYear());
  const startsOn = dateParts
    ? `${year}-${dateParts[2]}-${dateParts[1]}`
    : undefined;
  const endsOn = dateParts
    ? `${year}-${dateParts[4]}-${dateParts[3]}`
    : undefined;
  const genderCategory = tcode.startsWith("W") ? "women" : "men";
  const category = html
    .match(/<td>([^<]*(?:Pro Tour|Elite|Challenge|Futures)[^<]*)<\/td>/i)?.[1]
    ?.trim();
  const countryName = html
    .match(
      /<td>(?:Pro Tour|Elite|Challenge|Futures)[^<]*<\/td>\s*<td>([^<]+)<\/td>/i,
    )?.[1]
    ?.trim();
  const countryCode = compactFederationCode(countryName ?? "");
  const main = parseFivbMatchRows(
    fivbSection(html, "results_md"),
    tcode,
    title,
    year,
    genderCategory,
    "main-draw",
  );
  const qualification = parseFivbMatchRows(
    fivbSection(html, "results_qu"),
    tcode,
    title,
    year,
    genderCategory,
    "qualification",
  );
  const players = new Map(
    [...main.players, ...qualification.players].map((player) => [
      player.externalPersonId,
      player,
    ]),
  );
  for (const pagePlayer of parseFivbPagePlayers(html)) {
    const existing = players.get(pagePlayer.externalPersonId);
    players.set(pagePlayer.externalPersonId, {
      ...pagePlayer,
      countryCode: existing?.countryCode ?? pagePlayer.countryCode,
      raw: existing?.raw ?? pagePlayer.raw,
    });
  }
  const teamEntries = parseFivbTeamEntries(html).map((entry) => ({
    ...entry,
    players: entry.players.map((player) => ({
      ...player,
      displayName:
        players.get(player.externalPersonId)?.displayName ?? player.displayName,
    })),
  }));
  for (const entry of teamEntries) {
    for (const entryPlayer of entry.players) {
      const existing = players.get(entryPlayer.externalPersonId);
      if (!existing) {
        players.set(entryPlayer.externalPersonId, {
          externalPersonId: entryPlayer.externalPersonId,
          displayName: entryPlayer.displayName,
          profileUrl: `${fivbBase}/player?player_id=${entryPlayer.externalPersonId}`,
          countryCode: entry.countryCode,
          isProfessional: true,
          raw: {},
        });
      } else if (!existing.countryCode && entry.countryCode) {
        players.set(entryPlayer.externalPersonId, {
          ...existing,
          countryCode: entry.countryCode,
        });
      }
    }
  }
  const enrichParticipants = (match: ExternalMatchRecord) => ({
    ...match,
    participants: match.participants.map((participant) => ({
      ...participant,
      name:
        players.get(participant.externalPersonId)?.displayName ??
        participant.name,
    })),
  });
  const today = new Date().toISOString().slice(0, 10);
  const completed =
    Boolean(endsOn && endsOn < today) &&
    html.includes('id="ranking"') &&
    main.matches.some((match) => match.winnerSide);
  const live = Boolean(
    startsOn && startsOn <= today && (!endsOn || endsOn >= today) && !completed,
  );
  const eventInfoCells = pageCells(
    html.match(
      /<table[^>]*data-card-view="true"[^>]*>([\s\S]*?)<\/table>/i,
    )?.[1] ?? "",
  );
  const advertisedTeamCount = Number.parseInt(
    stripHtml(eventInfoCells[3] ?? ""),
    10,
  );
  const event: ProfessionalEventRecord = {
    externalEventId: tcode,
    sourceUrl: requestedUrl,
    name: title,
    location: countryName,
    countryCode,
    category,
    genderCategory,
    startsOn,
    endsOn,
    status: completed ? "completed" : live ? "live" : "upcoming",
    live,
    teamCount:
      advertisedTeamCount ||
      teamEntries.filter((entry) => entry.list === "main-draw").length,
    matchCount: main.matches.length + qualification.matches.length,
    raw: {
      tcode,
      engine,
      detailLevel: "tournament",
      countryName,
      advertisedTeamCount: advertisedTeamCount || undefined,
      teamEntries,
    },
  };
  return {
    source: "fivb-12ndr",
    requestedUrl,
    players: [...players.values()],
    matches: [
      ...main.matches.map(enrichParticipants),
      ...qualification.matches.map(enrichParticipants),
    ],
    events: [event],
    checkpoint: { tcode, engine, completed },
  };
}

export function parseFivbEventIndexHtml(
  html: string,
  season: number,
  today = new Date().toISOString().slice(0, 10),
): readonly ProfessionalEventRecord[] {
  const events: ProfessionalEventRecord[] = [];
  for (const tableMatch of html.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/gi)) {
    const table = tableMatch[0];
    if (
      !table.includes('data-field="Name"') ||
      !table.includes('data-field="Men"') ||
      !table.includes('data-field="Women"')
    ) {
      continue;
    }
    for (const rowMatch of table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const cells = pageCells(rowMatch[1] ?? "");
      if (cells.length < 5) continue;
      const category = stripHtml(cells[0] ?? "");
      const name = stripHtml(cells[1] ?? "");
      const countryName = stripHtml(cells[4] ?? "");
      const countryCode = compactFederationCode(countryName);
      const addGender = (cell: string, genderCategory: "men" | "women") => {
        const link = cell.match(
          /<a[^>]*href="([^"]*tcode=([A-Z0-9]+)[^"]*)"[^>]*>([^<]+)<\/a>/i,
        );
        if (!link) return;
        const dateRange = stripHtml(link[3] ?? "").match(
          /(\d{2})\.(\d{2})\.\s*-\s*(\d{2})\.(\d{2})\./,
        );
        const startsOn = dateRange
          ? `${season}-${dateRange[2]}-${dateRange[1]}`
          : undefined;
        const endsOn = dateRange
          ? `${season}-${dateRange[4]}-${dateRange[3]}`
          : undefined;
        const completed = Boolean(endsOn && endsOn < today);
        const live = Boolean(
          startsOn && startsOn <= today && (!endsOn || endsOn >= today),
        );
        events.push({
          externalEventId: link[2] ?? "",
          sourceUrl: `${fivbBase}/scripts/tournament.php?tcode=${link[2]}`,
          name,
          location: countryName,
          countryCode,
          category,
          genderCategory,
          startsOn,
          endsOn,
          status: completed ? "completed" : live ? "live" : "upcoming",
          live,
          teamCount: 0,
          matchCount: 0,
          raw: { countryName, detailLevel: "index" },
        });
      };
      addGender(cells[2] ?? "", "men");
      addGender(cells[3] ?? "", "women");
    }
  }
  return events;
}

export async function listFivbEvents(
  season = new Date().getUTCFullYear(),
): Promise<readonly ProfessionalEventRecord[]> {
  const requestedUrl = `${fivbBase}/?season=${season}&international=fivb`;
  const { html } = await scrapeHtml("fivb-12ndr", requestedUrl, {
    waitForMs: 2_500,
    timeoutMs: 90_000,
    proxy: "auto",
  });
  if (fivbUnavailable(html)) {
    throw new SandDataUpstreamError(
      "fivb-12ndr",
      "blocked",
      "FIVB returned its anti-bot interstitial.",
    );
  }
  return parseFivbEventIndexHtml(html, season);
}

interface VolleyballWorldPage {
  readonly date?: string;
  readonly teams?: readonly Record<string, unknown>[];
}

export async function importWorldRankings(
  count = 250,
): Promise<SourceImportResult> {
  const rankings: WorldRankingRecord[] = [];
  const players = new Map<string, ExternalPlayerRecord>();
  for (const [genderIndex, genderCategory] of [
    [0, "men"],
    [1, "women"],
  ] as const) {
    for (let page = 0; page < Math.ceil(count / 50); page += 1) {
      const response = await scrapeJson<VolleyballWorldPage>(
        "volleyball-world",
        `${volleyballWorldApi}/${genderIndex}/${page}/50`,
      );
      const teams = response.teams ?? [];
      for (const team of teams) {
        const rank =
          numberValue(team.rankToDisplay) ?? numberValue(team.rank) ?? 0;
        if (rank < 1) continue;
        const points = numberValue(team.points) ?? 0;
        const countryCode =
          stringValue(team.federationCode) ||
          stringValue(team.confederationCode);
        for (const name of [
          stringValue(team.player1Name),
          stringValue(team.player2Name),
        ]) {
          if (!name) continue;
          const externalPersonId = `${normalizePersonName(name)}:${countryCode.toLowerCase()}`;
          rankings.push({
            rankingDate:
              parseDate(stringValue(response.date)) ??
              new Date().toISOString().slice(0, 10),
            genderCategory,
            rank,
            points,
            externalPersonId,
            displayName: name,
            countryCode,
            previousRank:
              typeof team.trend === "number" && team.trend !== 0
                ? rank + team.trend
                : undefined,
            raw: team,
          });
          players.set(externalPersonId, {
            externalPersonId,
            displayName: name,
            countryCode,
            avatarUrl: stringValue(team.flagUrl) || undefined,
            isProfessional: true,
            raw: team,
          });
        }
      }
      if (teams.length < 50) break;
    }
  }
  return {
    source: "volleyball-world",
    requestedUrl: volleyballWorldApi,
    players: [...players.values()],
    matches: [],
    rankings,
    checkpoint: {
      records: rankings.length,
      rankingDates: [
        ...new Set(rankings.map((ranking) => ranking.rankingDate)),
      ],
    },
  };
}
