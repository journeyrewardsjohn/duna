/**
 * Prize money arithmetic. Pure, integer minor units (cents) throughout.
 *
 * One rounding rule everywhere: **largest remainder**. Each share is
 * rounded down, then the cents left over go one at a time to the shares
 * with the largest remainders (ties to the earlier share). The parts always
 * add up to the whole, to the cent.
 */

/** Splits `totalMinor` by `weights` (any non-negative integers). */
export function allocateLargestRemainder(
  totalMinor: number,
  weights: readonly number[],
): number[] {
  if (!Number.isSafeInteger(totalMinor) || totalMinor < 0) {
    throw new Error("A total is a whole number of cents, zero or more.");
  }
  if (weights.some((weight) => !Number.isSafeInteger(weight) || weight < 0)) {
    throw new Error("A weight is a whole number, zero or more.");
  }
  const sum = weights.reduce((total, weight) => total + weight, 0);
  if (weights.length === 0 || sum === 0) return weights.map(() => 0);
  const total = BigInt(totalMinor);
  const whole = BigInt(sum);
  const parts = weights.map((weight, index) => {
    const exact = total * BigInt(weight);
    return {
      index,
      floor: Number(exact / whole),
      remainder: exact % whole,
    };
  });
  let left = totalMinor - parts.reduce((total, part) => total + part.floor, 0);
  const order = [...parts].sort((first, second) =>
    first.remainder === second.remainder
      ? first.index - second.index
      : first.remainder > second.remainder
        ? -1
        : 1,
  );
  const result = parts.map((part) => part.floor);
  for (const part of order) {
    if (left <= 0) break;
    result[part.index] = (result[part.index] ?? 0) + 1;
    left -= 1;
  }
  return result;
}

/** One row of a prize table: places `from` to `to` (inclusive). */
export interface PrizePlace {
  readonly from: number;
  readonly to: number;
  /** `fixed`: paid to each team finishing in this row. */
  readonly amountMinor?: number;
  /** `percent_of_fees`: this row's share of the pool, in basis points. */
  readonly shareBps?: number;
}

export type PrizeMode = "none" | "fixed" | "percent_of_fees";

export interface PrizeTableRow {
  readonly from: number;
  readonly to: number;
  /** What the whole row is worth. */
  readonly rowMinor: number;
  /** What one team gets when every place of the row is taken singly. */
  readonly perTeamMinor: number;
}

/** Why a prize table cannot be saved, in words; empty when it can. */
export function prizeTableProblems(input: {
  readonly mode: PrizeMode;
  readonly places: readonly PrizePlace[];
  readonly poolShareBps?: number;
}): string[] {
  const problems: string[] = [];
  if (input.mode === "none") return problems;
  if (input.places.length === 0) {
    problems.push("Add at least one place.");
    return problems;
  }
  let expected = 1;
  for (const place of input.places) {
    if (
      !Number.isInteger(place.from) ||
      !Number.isInteger(place.to) ||
      place.from < 1 ||
      place.to < place.from
    ) {
      problems.push("Each row covers one place or a range of places.");
      return problems;
    }
    if (place.from !== expected) {
      problems.push(
        "Places start at 1st and follow on without a gap or an overlap.",
      );
      return problems;
    }
    expected = place.to + 1;
    if (input.mode === "fixed") {
      if (
        !Number.isSafeInteger(place.amountMinor) ||
        (place.amountMinor ?? -1) < 0
      )
        problems.push("Each place needs an amount of zero or more.");
    } else if (
      !Number.isInteger(place.shareBps) ||
      (place.shareBps ?? -1) < 0
    ) {
      problems.push("Each place needs a percentage of zero or more.");
    }
  }
  if (input.mode === "percent_of_fees") {
    if (
      !Number.isInteger(input.poolShareBps) ||
      (input.poolShareBps ?? 0) < 1 ||
      (input.poolShareBps ?? 0) > 10_000
    ) {
      problems.push(
        "The share of entry fees is more than 0% and at most 100%.",
      );
    }
    const total = input.places.reduce(
      (sum, place) => sum + (place.shareBps ?? 0),
      0,
    );
    if (total !== 10_000) {
      problems.push("The percentages for the places add up to 100%.");
    }
  }
  return [...new Set(problems)];
}

/** `fixed`: the pool is every row's amount for every place it covers. */
export function fixedPrizePoolMinor(places: readonly PrizePlace[]): number {
  return places.reduce(
    (sum, place) =>
      sum + (place.amountMinor ?? 0) * (place.to - place.from + 1),
    0,
  );
}

/** `percent_of_fees`: the pool from the fees collected, rounded down. */
export function percentPrizePoolMinor(
  feesMinor: number,
  poolShareBps: number,
): number {
  return Number(
    (BigInt(Math.max(0, feesMinor)) * BigInt(poolShareBps)) / 10_000n,
  );
}

/** The table as money: what each row, and each team in it, is worth. */
export function prizeTable(input: {
  readonly mode: PrizeMode;
  readonly places: readonly PrizePlace[];
  readonly poolMinor: number;
}): PrizeTableRow[] {
  if (input.mode === "none") return [];
  if (input.mode === "fixed") {
    return input.places.map((place) => ({
      from: place.from,
      to: place.to,
      rowMinor: (place.amountMinor ?? 0) * (place.to - place.from + 1),
      perTeamMinor: place.amountMinor ?? 0,
    }));
  }
  const rows = allocateLargestRemainder(
    input.poolMinor,
    input.places.map((place) => place.shareBps ?? 0),
  );
  return input.places.map((place, index) => {
    const count = place.to - place.from + 1;
    const rowMinor = rows[index] ?? 0;
    return {
      from: place.from,
      to: place.to,
      rowMinor,
      perTeamMinor: allocateLargestRemainder(
        rowMinor,
        Array.from({ length: count }, () => 1),
      )[0]!,
    };
  });
}

/**
 * What each team is owed from its final place.
 *
 * Teams that share a place take the places it spans together: three teams
 * tied 3rd take 3rd, 4th and 5th, and split what those places are worth
 * equally (largest remainder, the earlier team in the list first). A place
 * nobody finished in is not paid.
 */
export function prizeAwards(input: {
  readonly table: readonly PrizeTableRow[];
  /** Best place first; teams sharing a place carry the same `place`. */
  readonly placings: readonly {
    readonly teamId: string;
    readonly place: number;
  }[];
}): { teamId: string; place: number; amountMinor: number }[] {
  /** What each single place is worth. */
  const worth = new Map<number, number>();
  for (const row of input.table) {
    const count = row.to - row.from + 1;
    const each = allocateLargestRemainder(
      row.rowMinor,
      Array.from({ length: count }, () => 1),
    );
    for (let offset = 0; offset < count; offset += 1) {
      worth.set(row.from + offset, each[offset] ?? 0);
    }
  }
  const groups = new Map<number, string[]>();
  for (const placing of input.placings) {
    const list = groups.get(placing.place) ?? [];
    list.push(placing.teamId);
    groups.set(placing.place, list);
  }
  const awards: { teamId: string; place: number; amountMinor: number }[] = [];
  for (const [place, teamIds] of [...groups].sort(
    (first, second) => first[0] - second[0],
  )) {
    let pot = 0;
    for (let offset = 0; offset < teamIds.length; offset += 1) {
      pot += worth.get(place + offset) ?? 0;
    }
    const shares = allocateLargestRemainder(
      pot,
      teamIds.map(() => 1),
    );
    teamIds.forEach((teamId, index) => {
      const amountMinor = shares[index] ?? 0;
      if (amountMinor > 0) awards.push({ teamId, place, amountMinor });
    });
  }
  return awards;
}
