/**
 * How an event is played, in plain words (H-LIVE setup, step 1 and 2): the
 * four format cards over the draft's own fields (`StudioDivision.format`
 * and `poolPlay`: nothing new is stored), the sentence that says what a
 * format means for a field ("16 teams → 4 pools of 4 → top 2 advance →
 * 8-team bracket. About 31 matches."), the matches that sentence counts
 * (also what the schedule preview places on courts), and the division
 * templates. Pure.
 *
 * The match graph follows the draw engine's rules (`@duna/league-engine`):
 * a pool is a full round robin, a knockout of n teams plays n - 1 matches,
 * a double elimination plays 2n - 2 with one more only when a true double
 * elimination final needs its decider. Pools are filled in snake order, so
 * their sizes differ by at most one.
 */
import {
  entryWord,
  fitKobToField,
  newDivision,
  withFormat,
  type CompetitionFormat,
  type Gender,
  type StudioDivision,
  type StudioKind,
} from "./studio-model";

export type FormatChoice = "pools" | "single" | "double" | "kob";

export const FORMAT_CHOICES: readonly {
  readonly id: FormatChoice;
  readonly title: string;
  readonly words: string;
}[] = [
  {
    id: "pools",
    title: "Pool play into a bracket",
    words:
      "Everyone plays a few matches in a small group. The best of each group go on to a knockout.",
  },
  {
    id: "single",
    title: "Single elimination",
    words: "Win and move on, lose once and you're out. The shortest day.",
  },
  {
    id: "double",
    title: "Double elimination",
    words: "A second chance for everyone: a team is out after two losses.",
  },
  {
    id: "kob",
    title: "King / Queen of the Beach",
    words:
      "Players change partners every game, or fixed teams play timed rounds. The best move on.",
  },
];

/** The card a division's stored format reads as. */
export function choiceOf(
  division: Pick<StudioDivision, "format" | "poolPlay">,
): FormatChoice {
  if (division.format === "kob-qob") return "kob";
  if (division.poolPlay.enabled) return "pools";
  return division.format === "single-elimination" ? "single" : "double";
}

/** The card every division shares, or "mixed" when they differ. */
export function sharedChoice(
  divisions: readonly Pick<StudioDivision, "format" | "poolPlay">[],
): FormatChoice | "mixed" | undefined {
  const [first, ...rest] = divisions;
  if (!first) return undefined;
  const choice = choiceOf(first);
  return rest.every((division) => choiceOf(division) === choice)
    ? choice
    : "mixed";
}

/**
 * A division played the way a card says. A division whose draw exists
 * keeps its format (the server's rule); KOB keeps its own rounds.
 */
export function withChoice(
  division: StudioDivision,
  choice: FormatChoice,
): StudioDivision {
  if (division.competitionLocked) return division;
  if (choice === "kob") return withFormat(division, "kob-qob");
  const bracket: CompetitionFormat =
    choice === "single"
      ? "single-elimination"
      : choice === "double"
        ? division.format === "double-elimination-crossover"
          ? "double-elimination-crossover"
          : "double-elimination-true"
        : division.format === "kob-qob"
          ? "single-elimination"
          : division.format;
  const next = withFormat(division, bracket);
  return {
    ...next,
    priceBasis:
      division.format === "kob-qob" ? "per-team" : division.priceBasis,
    poolPlay: { ...next.poolPlay, enabled: choice === "pools" },
  };
}

/** Copies one division's way of playing onto another (new divisions start alike). */
export function withFormatOf(
  division: StudioDivision,
  model: StudioDivision,
): StudioDivision {
  if (division.competitionLocked) return division;
  if (model.format === "kob-qob") {
    const kob = withFormat(division, "kob-qob");
    return model.kob
      ? {
          ...kob,
          kob: fitKobToField(model.kob, division.maximumTeams),
          teamFormat: model.kob.entryMode === "individual" ? "solo" : "doubles",
        }
      : kob;
  }
  return {
    ...withChoice(division, choiceOf(model)),
    format: model.format,
    poolPlay: { ...model.poolPlay },
  };
}

/* ───────────────────────────── The matches ───────────────────────────── */

/** One match of a format before any team is known. */
export interface PreviewMatch {
  readonly id: string;
  /** The two sides: a seed's id, or a placeholder for "whoever comes through". */
  readonly teams: readonly [string, string];
  /** Matches that must end first. */
  readonly dependsOn: readonly string[];
  /** A fixed length (a timed KOB round); otherwise the estimate applies. */
  readonly minutes?: number;
  /** Played only if needed (a true double elimination's decider). */
  readonly ifNecessary?: boolean;
  readonly stage: "pool" | "bracket" | "final" | "round";
}

interface Entrant {
  readonly team?: string;
  readonly dependsOn: readonly string[];
}

/** Pool sizes for `teams` in pools of about `perPool`: snake order, sizes within one. */
export function poolSizes(teams: number, perPool: number): number[] {
  const size = Math.max(2, Math.floor(perPool));
  if (teams < 2) return [];
  const count = Math.max(1, Math.ceil(teams / size));
  const base = Math.floor(teams / count);
  const extra = teams % count;
  return Array.from({ length: count }, (_, index) =>
    index < extra ? base + 1 : base,
  );
}

function pairUp(
  entrants: readonly Entrant[],
  id: (index: number) => string,
  stage: PreviewMatch["stage"],
  out: PreviewMatch[],
): Entrant[] {
  const next: Entrant[] = [];
  for (let index = 0; index < entrants.length; index += 2) {
    const left = entrants[index]!;
    const right = entrants[index + 1];
    if (!right) {
      next.push(left);
      continue;
    }
    const matchId = id(out.length);
    out.push({
      id: matchId,
      teams: [left.team ?? `${matchId}:a`, right.team ?? `${matchId}:b`],
      dependsOn: [...left.dependsOn, ...right.dependsOn],
      stage,
    });
    next.push({ dependsOn: [matchId] });
  }
  return next;
}

/** A knockout: byes go to the first entrants, then rounds halve the field. */
function knockout(
  entrants: readonly Entrant[],
  prefix: string,
  out: PreviewMatch[],
  dropped?: Entrant[][],
): Entrant | undefined {
  if (entrants.length === 0) return undefined;
  const size = 2 ** Math.ceil(Math.log2(Math.max(1, entrants.length)));
  const byes = size - entrants.length;
  let round = 1;
  const first: PreviewMatch[] = [];
  let alive = [
    ...entrants.slice(0, byes),
    ...pairUp(
      entrants.slice(byes),
      (index) => `${prefix}-w${round}-${index}`,
      "bracket",
      first,
    ),
  ];
  out.push(...first);
  dropped?.push(first.map((match) => ({ dependsOn: [match.id] })));
  while (alive.length > 1) {
    round += 1;
    const played: PreviewMatch[] = [];
    const at = round;
    alive = pairUp(
      alive,
      (index) => `${prefix}-w${at}-${index}`,
      "bracket",
      played,
    );
    out.push(...played);
    dropped?.push(played.map((match) => ({ dependsOn: [match.id] })));
  }
  return alive[0];
}

function elimination(
  entrants: readonly Entrant[],
  format: CompetitionFormat,
  prefix: string,
  out: PreviewMatch[],
) {
  // The engine plays a field of two as a single final.
  if (format === "single-elimination" || entrants.length < 3) {
    knockout(entrants, prefix, out);
    return;
  }
  const dropped: Entrant[][] = [];
  const champion = knockout(entrants, prefix, out, dropped);
  let alive: Entrant[] = [];
  let step = 0;
  const contenders = (list: readonly Entrant[]) => {
    step += 1;
    const at = step;
    const played: PreviewMatch[] = [];
    const next = pairUp(
      list,
      (index) => `${prefix}-c${at}-${index}`,
      "bracket",
      played,
    );
    out.push(...played);
    return next;
  };
  dropped.forEach((losers, index) => {
    if (index === 0) {
      alive = contenders(losers);
      return;
    }
    while (alive.length > losers.length && alive.length > 1) {
      alive = contenders(alive);
    }
    // Survivors meet the teams dropping in, one for one.
    const mixed: Entrant[] = [];
    const longest = Math.max(alive.length, losers.length);
    for (let at = 0; at < longest; at += 1) {
      if (alive[at]) mixed.push(alive[at]!);
      if (losers[at]) mixed.push(losers[at]!);
    }
    alive = contenders(mixed);
  });
  while (alive.length > 1) alive = contenders(alive);
  const challenger = alive[0];
  if (!champion || !challenger) return;
  const finalId = `${prefix}-final`;
  out.push({
    id: finalId,
    teams: [`${finalId}:a`, `${finalId}:b`],
    dependsOn: [...champion.dependsOn, ...challenger.dependsOn],
    stage: "final",
  });
  if (format === "double-elimination-true") {
    out.push({
      id: `${prefix}-decider`,
      teams: [`${finalId}:a`, `${finalId}:b`],
      dependsOn: [finalId],
      ifNecessary: true,
      stage: "final",
    });
  }
}

function kobMatches(division: StudioDivision, prefix: string): PreviewMatch[] {
  const out: PreviewMatch[] = [];
  const kob = division.kob
    ? fitKobToField(division.kob, division.maximumTeams)
    : undefined;
  if (!kob) return out;
  let field = division.maximumTeams;
  let before: string[] = [];
  kob.stages.forEach((stage, stageIndex) => {
    const ids: string[] = [];
    if (kob.entryMode === "team") {
      // One timed round: every team still in plays on the clock.
      const id = `${prefix}-k${stageIndex}`;
      out.push({
        id,
        teams: [`${id}:a`, `${id}:b`],
        dependsOn: before,
        minutes: stage.durationMinutes ?? 15,
        stage: "round",
      });
      ids.push(id);
    } else {
      poolSizes(field, stage.poolSize).forEach((size, pool) => {
        // Four players a game; each plays the round's guaranteed games.
        const games = Math.max(
          1,
          Math.ceil((size * Math.max(1, stage.guaranteedGames)) / 4),
        );
        const atOnce = Math.max(1, Math.floor(size / 4));
        const mine: string[] = [];
        for (let game = 0; game < games; game += 1) {
          const id = `${prefix}-k${stageIndex}-p${pool}-${game}`;
          const earlier = mine[game - atOnce];
          out.push({
            id,
            teams: [`${id}:a`, `${id}:b`],
            dependsOn: earlier ? [earlier] : before,
            stage: "round",
          });
          mine.push(id);
        }
        ids.push(...mine.slice(-atOnce));
      });
    }
    before = ids;
    field = Math.min(field, stage.advanceCount);
  });
  return out;
}

/** A round robin in rounds (the circle method): every pair meets once. */
function roundRobinRounds(
  members: readonly string[],
): (readonly [string, string])[][] {
  const seats: (string | undefined)[] = [...members];
  if (seats.length % 2 === 1) seats.push(undefined);
  const rounds: (readonly [string, string])[][] = [];
  for (let round = 0; round < seats.length - 1; round += 1) {
    const pairs: (readonly [string, string])[] = [];
    for (let index = 0; index < seats.length / 2; index += 1) {
      const left = seats[index];
      const right = seats[seats.length - 1 - index];
      if (left && right) pairs.push([left, right]);
    }
    rounds.push(pairs);
    // The first seat stays; the rest turn one place.
    seats.splice(1, 0, seats.pop());
  }
  return rounds;
}

/**
 * Every match a division plays when it fills (`entries`, by default its
 * capacity), in an order a day could be played in.
 */
export function previewMatches(
  division: StudioDivision,
  entries: number = division.maximumTeams,
): PreviewMatch[] {
  const prefix = division.key;
  const teams = Math.max(0, Math.floor(entries));
  if (division.format === "kob-qob") {
    return kobMatches({ ...division, maximumTeams: teams }, prefix);
  }
  const out: PreviewMatch[] = [];
  if (teams < 2) return out;
  const seed = (index: number) => `${prefix}-s${index + 1}`;
  if (!division.poolPlay.enabled) {
    elimination(
      Array.from({ length: teams }, (_, index) => ({
        team: seed(index),
        dependsOn: [],
      })),
      division.format,
      prefix,
      out,
    );
    return out;
  }
  const sizes = poolSizes(teams, division.poolPlay.teamsPerPool);
  const pools: string[][] = sizes.map(() => []);
  // Snake order: 1 2 3 4, 8 7 6 5, 9 …
  for (let index = 0; index < teams; index += 1) {
    const cycle = Math.floor(index / sizes.length);
    const offset = index % sizes.length;
    const pool = cycle % 2 === 0 ? offset : sizes.length - 1 - offset;
    pools[pool]!.push(seed(index));
  }
  const qualifiers: Entrant[] = [];
  const poolMatchIds: string[][] = pools.map(() => []);
  // Each pool is a round robin played in rounds (every team once a round),
  // and the pools play their rounds side by side, as a real day does.
  const rounds = pools.map((members) => roundRobinRounds(members));
  const most = Math.max(0, ...rounds.map((pool) => pool.length));
  for (let round = 0; round < most; round += 1) {
    rounds.forEach((pool, at) => {
      for (const [left, right] of pool[round] ?? []) {
        const id = `${prefix}-p${at}-r${round}-${poolMatchIds[at]!.length}`;
        out.push({ id, teams: [left, right], dependsOn: [], stage: "pool" });
        poolMatchIds[at]!.push(id);
      }
    });
  }
  const advancing = Math.max(0, Math.floor(division.poolPlay.teamsAdvancing));
  for (let rank = 0; rank < advancing; rank += 1) {
    pools.forEach((members, pool) => {
      if (rank < members.length) {
        qualifiers.push({ dependsOn: poolMatchIds[pool]! });
      }
    });
  }
  if (qualifiers.length >= 2) {
    elimination(qualifiers, division.format, `${prefix}-b`, out);
  }
  return out;
}

/* ───────────────────────────── The sentence ───────────────────────────── */

export interface FormatPreview {
  /** "16 teams", "4 pools of 4", "top 2 advance", "8-team bracket". */
  readonly parts: readonly string[];
  /** Matches played for certain. */
  readonly matches: number;
  /** One more may be needed (a true double elimination's deciding final). */
  readonly decider: boolean;
  /** The parts joined with arrows, then the count. */
  readonly sentence: string;
}

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

function sizesWords(sizes: readonly number[]): string {
  const low = Math.min(...sizes);
  const high = Math.max(...sizes);
  return `${plural(sizes.length, "pool")} of ${low === high ? low : `${low} or ${high}`}`;
}

/** What a division's format means for a full field, in one line. */
export function formatPreview(
  division: StudioDivision,
  entries: number = division.maximumTeams,
): FormatPreview {
  const teams = Math.max(0, Math.floor(entries));
  const who = entryWord(division);
  const all = previewMatches(division, teams);
  const matches = all.filter((match) => !match.ifNecessary).length;
  const decider = all.some((match) => match.ifNecessary);
  const parts: string[] = [`${teams} ${teams === 1 ? who.slice(0, -1) : who}`];
  if (teams < 2) {
    return {
      parts,
      matches: 0,
      decider: false,
      sentence: `${parts[0]}: too few to play.`,
    };
  }
  if (division.format === "kob-qob") {
    const kob = division.kob ? fitKobToField(division.kob, teams) : undefined;
    let field = teams;
    kob?.stages.forEach((stage, index) => {
      const last = index === kob.stages.length - 1;
      const through = Math.min(field, stage.advanceCount);
      parts.push(
        kob.entryMode === "team"
          ? `${stage.name}: ${stage.durationMinutes ?? 15} minutes on the clock, ${last ? plural(through, "winner") : `${through} go through`}`
          : `${stage.name}: ${sizesWords(poolSizes(field, stage.poolSize))}, ${last ? plural(through, "winner") : `${through} go through`}`,
      );
      field = through;
    });
  } else if (division.poolPlay.enabled) {
    const sizes = poolSizes(teams, division.poolPlay.teamsPerPool);
    const through = sizes.reduce(
      (total, size) =>
        total + Math.min(size, Math.max(0, division.poolPlay.teamsAdvancing)),
      0,
    );
    parts.push(sizesWords(sizes));
    if (through >= 2) {
      parts.push(
        `top ${Math.min(division.poolPlay.teamsAdvancing, Math.max(...sizes))} advance`,
        `${through}-team ${division.format === "single-elimination" ? "bracket" : "double elimination"}`,
      );
    } else {
      parts.push("the pool decides it");
    }
  } else if (division.format === "single-elimination") {
    const size = 2 ** Math.ceil(Math.log2(teams));
    parts.push(
      `${plural(Math.log2(size), "round")} of knockout${size > teams ? ` (${plural(size - teams, "bye")})` : ""}`,
      "1 champion",
    );
  } else {
    parts.push(
      "winners' side and second-chance side",
      division.format === "double-elimination-true"
        ? "final, with a decider if needed"
        : "crossover final",
    );
  }
  const noun =
    division.format === "kob-qob"
      ? division.kob?.entryMode === "team"
        ? "round"
        : "game"
      : "match";
  const count = `About ${plural(matches, noun, noun === "match" ? "matches" : `${noun}s`)}${decider ? ", one more if the final needs a decider" : ""}.`;
  return {
    parts,
    matches,
    decider,
    sentence: `${parts.join(" → ")}. ${count}`,
  };
}

/* ───────────────────────────── Templates ───────────────────────────── */

export interface DivisionTemplate {
  readonly id: string;
  readonly name: string;
  readonly gender: Gender;
  /** Juniors: the oldest age that may enter. */
  readonly oldest?: number;
}

/** Common divisions, one tap each. A fee is never part of a template. */
export const DIVISION_TEMPLATES: readonly DivisionTemplate[] = [
  { id: "mens-open", name: "Men's Open", gender: "mens" },
  { id: "womens-open", name: "Women's Open", gender: "womens" },
  { id: "coed-aa", name: "Coed AA", gender: "coed" },
  { id: "coed-b", name: "Coed B", gender: "coed" },
  { id: "juniors-18u", name: "Juniors 18U", gender: "open", oldest: 18 },
  { id: "juniors-16u", name: "Juniors 16U", gender: "open", oldest: 16 },
  { id: "juniors-14u", name: "Juniors 14U", gender: "open", oldest: 14 },
  { id: "juniors-12u", name: "Juniors 12U", gender: "open", oldest: 12 },
];

/**
 * A new division from a template, played like the event's first division
 * (so the format chosen in step 1 carries over). Its fee stays unset.
 */
export function divisionFromTemplate(
  kind: StudioKind,
  template: DivisionTemplate,
  model?: StudioDivision,
): StudioDivision {
  const fresh = newDivision(kind, template.name);
  const shaped = model
    ? {
        ...withFormatOf(
          { ...fresh, maximumTeams: model.maximumTeams },
          { ...model, competitionLocked: false },
        ),
        minimumTeams: model.minimumTeams,
        seeding: model.seeding,
        surface: model.surface,
      }
    : fresh;
  return {
    ...shaped,
    gender: template.gender,
    ...(template.oldest !== undefined
      ? { age: { enabled: true, minimum: 0, maximum: template.oldest } }
      : {}),
  };
}

/** A division's limits in a few words: "Sand Rating 3 to 6 · ages 0 to 18", or "Anyone". */
export function limitsWords(
  division: Pick<StudioDivision, "rating" | "age">,
): string {
  const parts: string[] = [];
  if (division.rating.enabled) {
    parts.push(
      division.rating.minimum !== null && division.rating.maximum !== null
        ? `Sand Rating ${division.rating.minimum} to ${division.rating.maximum}`
        : "Sand Rating range to finish",
    );
  }
  if (division.age.enabled) {
    parts.push(
      division.age.minimum !== null && division.age.maximum !== null
        ? division.age.minimum === 0
          ? `Ages ${division.age.maximum} and under`
          : `Ages ${division.age.minimum} to ${division.age.maximum}`
        : "Age range to finish",
    );
  }
  return parts.length ? parts.join(" · ") : "Anyone";
}
