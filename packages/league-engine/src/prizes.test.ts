import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  allocateLargestRemainder,
  fixedPrizePoolMinor,
  percentPrizePoolMinor,
  prizeAwards,
  prizeTable,
  prizeTableProblems,
} from "./index";

describe("largest remainder", () => {
  it("rounds down, then gives the cents left over to the largest remainders", () => {
    // $100.00 at 50 / 30 / 20 is exact.
    expect(allocateLargestRemainder(10_000, [5_000, 3_000, 2_000])).toEqual([
      5_000, 3_000, 2_000,
    ]);
    // $100.00 in three: 3333.33 each. One cent left: to the first.
    expect(allocateLargestRemainder(10_000, [1, 1, 1])).toEqual([
      3_334, 3_333, 3_333,
    ]);
    // $0.05 at 60 / 25 / 15: 3.0, 1.25, 0.75. The cent goes to the 0.75.
    expect(allocateLargestRemainder(5, [6_000, 2_500, 1_500])).toEqual([
      3, 1, 1,
    ]);
    expect(allocateLargestRemainder(0, [1, 2])).toEqual([0, 0]);
    expect(allocateLargestRemainder(100, [0, 0])).toEqual([0, 0]);
    expect(() => allocateLargestRemainder(-1, [1])).toThrow();
    expect(() => allocateLargestRemainder(1.5, [1])).toThrow();
  });

  it("always adds up to the whole, with no share off by more than a cent (property)", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 5_000_000 }),
        fc.array(fc.integer({ min: 0, max: 10_000 }), {
          minLength: 1,
          maxLength: 12,
        }),
        (total, weights) => {
          const parts = allocateLargestRemainder(total, weights);
          const sum = weights.reduce((a, b) => a + b, 0);
          expect(parts.reduce((a, b) => a + b, 0)).toBe(sum === 0 ? 0 : total);
          if (sum === 0) return;
          parts.forEach((part, index) => {
            const exact = (total * weights[index]!) / sum;
            expect(Math.abs(part - exact)).toBeLessThan(1);
            expect(Number.isInteger(part)).toBe(true);
          });
        },
      ),
    );
  });
});

describe("a prize table", () => {
  const fixed = [
    { from: 1, to: 1, amountMinor: 50_000 },
    { from: 2, to: 2, amountMinor: 25_000 },
    { from: 3, to: 4, amountMinor: 10_000 },
  ];
  const percent = [
    { from: 1, to: 1, shareBps: 5_000 },
    { from: 2, to: 2, shareBps: 3_000 },
    { from: 3, to: 4, shareBps: 2_000 },
  ];

  it("says what is wrong with a table in words", () => {
    expect(prizeTableProblems({ mode: "none", places: [] })).toEqual([]);
    expect(prizeTableProblems({ mode: "fixed", places: fixed })).toEqual([]);
    expect(prizeTableProblems({ mode: "fixed", places: [] })).toEqual([
      "Add at least one place.",
    ]);
    expect(
      prizeTableProblems({
        mode: "fixed",
        places: [
          { from: 1, to: 1, amountMinor: 100 },
          { from: 3, to: 3, amountMinor: 100 },
        ],
      }),
    ).toEqual([
      "Places start at 1st and follow on without a gap or an overlap.",
    ]);
    expect(
      prizeTableProblems({
        mode: "fixed",
        places: [{ from: 1, to: 1, amountMinor: 12.5 }],
      }),
    ).toEqual(["Each place needs an amount of zero or more."]);
    expect(
      prizeTableProblems({
        mode: "percent_of_fees",
        poolShareBps: 6_000,
        places: percent,
      }),
    ).toEqual([]);
    expect(
      prizeTableProblems({
        mode: "percent_of_fees",
        poolShareBps: 6_000,
        places: [
          { from: 1, to: 1, shareBps: 6_000 },
          { from: 2, to: 2, shareBps: 3_000 },
        ],
      }),
    ).toEqual(["The percentages for the places add up to 100%."]);
    expect(
      prizeTableProblems({
        mode: "percent_of_fees",
        poolShareBps: 0,
        places: percent,
      }),
    ).toEqual(["The share of entry fees is more than 0% and at most 100%."]);
  });

  it("totals a fixed table and splits a percentage pool so the rows add up to it", () => {
    expect(fixedPrizePoolMinor(fixed)).toBe(95_000);
    expect(
      prizeTable({ mode: "fixed", places: fixed, poolMinor: 95_000 }),
    ).toEqual([
      { from: 1, to: 1, rowMinor: 50_000, perTeamMinor: 50_000 },
      { from: 2, to: 2, rowMinor: 25_000, perTeamMinor: 25_000 },
      { from: 3, to: 4, rowMinor: 20_000, perTeamMinor: 10_000 },
    ]);
    // 60% of $1,283.33 in fees is $769.998: the pool is $769.99.
    const pool = percentPrizePoolMinor(128_333, 6_000);
    expect(pool).toBe(76_999);
    const table = prizeTable({
      mode: "percent_of_fees",
      places: percent,
      poolMinor: pool,
    });
    // Exact shares: 38,499.5 / 23,099.7 / 15,399.8. Rounded down they leave
    // two cents, which go to the two largest remainders (.8, then .7).
    expect(table.map((row) => row.rowMinor)).toEqual([38_499, 23_100, 15_400]);
    expect(table.reduce((sum, row) => sum + row.rowMinor, 0)).toBe(pool);
    // 3rd and 4th share $154.00.
    expect(table[2]!.perTeamMinor).toBe(7_700);
  });

  it("pays each place, and teams that share a place split the places they span", () => {
    const table = prizeTable({
      mode: "fixed",
      places: fixed,
      poolMinor: 95_000,
    });
    expect(
      prizeAwards({
        table,
        placings: [
          { teamId: "a", place: 1 },
          { teamId: "b", place: 2 },
          { teamId: "c", place: 3 },
          { teamId: "d", place: 3 },
          { teamId: "e", place: 5 },
        ],
      }),
    ).toEqual([
      { teamId: "a", place: 1, amountMinor: 50_000 },
      { teamId: "b", place: 2, amountMinor: 25_000 },
      { teamId: "c", place: 3, amountMinor: 10_000 },
      { teamId: "d", place: 3, amountMinor: 10_000 },
    ]);
    // Two teams tied 1st take 1st and 2nd together: $375.00 each.
    expect(
      prizeAwards({
        table,
        placings: [
          { teamId: "a", place: 1 },
          { teamId: "b", place: 1 },
          { teamId: "c", place: 3 },
        ],
      }),
    ).toEqual([
      { teamId: "a", place: 1, amountMinor: 37_500 },
      { teamId: "b", place: 1, amountMinor: 37_500 },
      { teamId: "c", place: 3, amountMinor: 10_000 },
    ]);
  });

  it("never pays out more than the pool, whatever the placings (property)", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 2_000_000 }),
        fc.array(fc.integer({ min: 1, max: 3 }), {
          minLength: 1,
          maxLength: 8,
        }),
        (pool, groups) => {
          const table = prizeTable({
            mode: "percent_of_fees",
            places: percent,
            poolMinor: pool,
          });
          let place = 1;
          const placings: { teamId: string; place: number }[] = [];
          for (const size of groups) {
            for (let n = 0; n < size; n += 1)
              placings.push({ teamId: `t${placings.length}`, place });
            place += size;
          }
          const awards = prizeAwards({ table, placings });
          const paid = awards.reduce(
            (sum, award) => sum + award.amountMinor,
            0,
          );
          expect(paid).toBeLessThanOrEqual(pool);
          // With at least four teams placed, every cent of the pool is owed.
          if (placings.length >= 4) expect(paid).toBe(pool);
        },
      ),
    );
  });
});
