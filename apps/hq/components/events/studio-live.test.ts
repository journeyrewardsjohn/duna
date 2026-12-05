import { describe, expect, it } from "vitest";
import {
  DEFAULT_LIVE,
  entryRuleWords,
  EVERYONE,
  hasLiveChanges,
  isJuniorDivision,
  liveChanges,
  liveFromServer,
  liveOf,
  liveReview,
  nextPlace,
  NO_PRIZE,
  percentTotal,
  prizeProblem,
  prizeWords,
  reflowPlaces,
  spectatorCourtsOf,
  spectatorCourtsWords,
  STARTING_PLACES,
  toPrizeInput,
  withDivisionLive,
  type StudioLive,
  type StudioPrize,
} from "./studio-live";

const adult = { enabled: false, maximum: null } as const;
const junior = { enabled: true, maximum: 18 } as const;
const memberships = [
  { id: "t1", name: "Club membership" },
  { id: "t2", name: "Founders" },
];
const money = (minor: number) => `$${(minor / 100).toFixed(0)}`;

const percent: StudioPrize = {
  mode: "percent_of_fees",
  poolPercent: 60,
  places: STARTING_PLACES,
};
const fixed: StudioPrize = {
  mode: "fixed",
  poolPercent: null,
  places: [
    { from: 1, to: 1, amountMinor: 50_000, percent: null },
    { from: 2, to: 2, amountMinor: 25_000, percent: null },
    { from: 3, to: 4, amountMinor: 10_000, percent: null },
  ],
};

describe("prize money as typed", () => {
  it("keeps the places following on from 1st, with shared places", () => {
    expect(
      reflowPlaces([
        { from: 1, to: 2, amountMinor: null, percent: 60 },
        { from: 2, to: 2, amountMinor: null, percent: 40 },
      ]).map(({ from, to }) => [from, to]),
    ).toEqual([
      [1, 2],
      [3, 3],
    ]);
    expect(nextPlace(STARTING_PLACES)).toMatchObject({ from: 5, to: 5 });
  });

  it("adds the percentages up live, to the hundredth", () => {
    expect(percentTotal(STARTING_PLACES)).toBe(100);
    expect(
      percentTotal(
        [33.33, 33.33, 33.34].map((value, index) => ({
          from: index + 1,
          to: index + 1,
          amountMinor: null,
          percent: value,
        })),
      ),
    ).toBe(100);
  });

  it("says what is wrong, in a sentence", () => {
    expect(prizeProblem(NO_PRIZE)).toBeUndefined();
    expect(prizeProblem(percent)).toBeUndefined();
    expect(prizeProblem(fixed)).toBeUndefined();
    expect(
      prizeProblem({
        ...percent,
        places: percent.places.map((place, index) =>
          index === 0 ? { ...place, percent: 40 } : place,
        ),
      }),
    ).toBe("The places add up to 90%. They must add up to 100%.");
    expect(prizeProblem({ ...percent, poolPercent: null })).toContain(
      "what share of the entry fees",
    );
    expect(
      prizeProblem({
        ...fixed,
        places: [{ from: 1, to: 1, amountMinor: null, percent: null }],
      }),
    ).toBe("Enter an amount for every place.");
  });

  it("sends basis points and cents, and nothing it worked out", () => {
    expect(toPrizeInput(percent)).toEqual({
      mode: "percent_of_fees",
      poolShareBps: 6_000,
      places: [
        { from: 1, to: 1, shareBps: 5_000 },
        { from: 2, to: 2, shareBps: 3_000 },
        { from: 3, to: 4, shareBps: 2_000 },
      ],
    });
    expect(toPrizeInput(fixed)).toMatchObject({
      mode: "fixed",
      places: [
        { from: 1, to: 1, amountMinor: 50_000 },
        { from: 2, to: 2, amountMinor: 25_000 },
        { from: 3, to: 4, amountMinor: 10_000 },
      ],
    });
    expect(toPrizeInput(NO_PRIZE)).toEqual({ mode: "none" });
    expect(prizeWords(fixed, money)).toBe(
      "1st $500, 2nd $250, 3rd–4th $100 each",
    );
    expect(prizeWords(percent, money)).toBe(
      "60% of entry fees: 1st 50%, 2nd 30%, 3rd–4th 20%",
    );
  });
});

describe("who can enter", () => {
  it("words the rule: everyone, any membership, chosen plans, captain only", () => {
    expect(entryRuleWords(EVERYONE, memberships)).toBe("Everyone");
    expect(
      entryRuleWords(
        { access: "members_only", tierIds: [], teamRule: "every_player" },
        memberships,
      ),
    ).toBe("Members only: any membership, every player");
    expect(
      entryRuleWords(
        { access: "members_only", tierIds: ["t2"], teamRule: "captain_only" },
        memberships,
      ),
    ).toBe("Members only: Founders, the captain");
  });

  it("a draft without settings has the server's defaults", () => {
    expect(liveOf({})).toBe(DEFAULT_LIVE);
    expect(DEFAULT_LIVE.scoreAccess).toBe("anyone_signed_in");
  });
});

describe("what a save sends", () => {
  const divisions = [
    { key: "a", id: "div-a", name: "Men's Open", age: adult },
    { key: "b", id: "div-b", name: "Juniors 18U", age: junior },
    { key: "c", name: "Not saved yet", age: adult },
  ];
  const members = {
    access: "members_only",
    tierIds: ["t1"],
    teamRule: "every_player",
  } as const;

  it("sends only what changed, and nothing for a division Duna does not have yet", () => {
    let live: StudioLive = { ...DEFAULT_LIVE, scoreAccess: "staff_only" };
    live = withDivisionLive(live, "a", () => ({
      entry: members,
      prize: fixed,
    }));
    live = withDivisionLive(live, "c", () => ({ prize: fixed }));
    const changes = liveChanges({
      live,
      saved: DEFAULT_LIVE,
      divisions,
      canSetPrizes: true,
    });
    expect(changes.scoreAccess).toBe("staff_only");
    expect(changes.entry).toBeUndefined();
    expect(changes.divisions).toEqual([
      {
        key: "a",
        divisionId: "div-a",
        entry: members,
        prize: toPrizeInput(fixed),
      },
    ]);
    expect(
      hasLiveChanges(
        liveChanges({ live, saved: live, divisions, canSetPrizes: true }),
      ),
    ).toBe(false);
  });

  it("never sends prize money for a junior division, a broken table, or a role that may not set it", () => {
    const live = withDivisionLive(
      withDivisionLive(DEFAULT_LIVE, "a", () => ({
        prize: { ...percent, poolPercent: null },
      })),
      "b",
      () => ({ prize: fixed }),
    );
    expect(
      liveChanges({ live, saved: DEFAULT_LIVE, divisions, canSetPrizes: true })
        .divisions,
    ).toEqual([]);
    const ok = withDivisionLive(DEFAULT_LIVE, "a", () => ({ prize: fixed }));
    expect(
      liveChanges({
        live: ok,
        saved: DEFAULT_LIVE,
        divisions,
        canSetPrizes: false,
      }).divisions,
    ).toEqual([]);
  });

  it("a division going back to the event's rule sends inherit", () => {
    const saved = withDivisionLive(DEFAULT_LIVE, "a", () => ({
      entry: members,
    }));
    expect(
      liveChanges({
        live: DEFAULT_LIVE,
        saved,
        divisions,
        canSetPrizes: true,
      }).divisions,
    ).toEqual([{ key: "a", divisionId: "div-a", entry: "inherit" }]);
  });

  it("reads what Duna holds into the draft's shape", () => {
    const live = liveFromServer({
      scoreAccess: "entrants_and_officials",
      entry: {
        event: EVERYONE,
        divisions: [
          { divisionId: "div-a", inherited: false, ...members },
          { divisionId: "div-b", inherited: true, ...EVERYONE },
        ],
      },
      prizes: [
        {
          divisionId: "div-a",
          mode: "percent_of_fees",
          poolShareBps: 6_000,
          table: [
            { from: 1, to: 1, amountMinor: 36_000, shareBps: 5_000 },
            { from: 2, to: 2, amountMinor: 21_600, shareBps: 3_000 },
            { from: 3, to: 4, amountMinor: 7_200, shareBps: 2_000 },
          ],
        },
      ],
      divisions,
    });
    expect(live.scoreAccess).toBe("entrants_and_officials");
    expect(Object.keys(live.divisions)).toEqual(["a"]);
    expect(live.divisions.a?.entry).toEqual(members);
    // The amounts of a percentage table are the server's: not kept as input.
    expect(live.divisions.a?.prize).toEqual(percent);
  });
});

describe("the review", () => {
  it("lists who can enter, who keeps score and each prize", () => {
    const live = withDivisionLive(DEFAULT_LIVE, "a", () => ({ prize: fixed }));
    const lines = liveReview({
      live,
      divisions: [{ key: "a", name: "Men's Open", age: adult }],
      memberships,
      money,
    });
    expect(lines.map((line) => line.words)).toEqual([
      "Who can enter: Everyone.",
      "Who may keep score: Anyone signed in.",
      "Streams on matches: On.",
      "Spectators see court numbers.",
      "Men's Open prize money: 1st $500, 2nd $250, 3rd–4th $100 each. The club pays winners itself.",
    ]);
    expect(lines.every((line) => line.state === "ready")).toBe(true);
  });

  it("sends the streams setting only when it changed, and reads an older draft as on", () => {
    const none = liveChanges({
      live: DEFAULT_LIVE,
      saved: { ...DEFAULT_LIVE, streams: "on" },
      divisions: [],
      canSetPrizes: true,
    });
    expect(none.streams).toBeUndefined();
    expect(hasLiveChanges(none)).toBe(false);
    const changed = liveChanges({
      live: { ...DEFAULT_LIVE, streams: "club_only" },
      saved: DEFAULT_LIVE,
      divisions: [],
      canSetPrizes: true,
    });
    expect(changed.streams).toBe("club_only");
    expect(hasLiveChanges(changed)).toBe(true);
  });

  it("gives a fix row when a prize division became a junior division", () => {
    const live = withDivisionLive(DEFAULT_LIVE, "a", () => ({ prize: fixed }));
    const division = { key: "a", name: "Men's Open", age: junior };
    expect(isJuniorDivision(division)).toBe(true);
    const line = liveReview({
      live,
      divisions: [division],
      memberships,
      money,
    }).find((entry) => entry.id === "live.prize.a");
    expect(line).toMatchObject({
      state: "blocked",
      step: "divisions",
      field: "divisions.0.prize",
      removePrizeKey: "a",
    });
    expect(line?.words).toContain("adult divisions only");
  });
});

describe("spectators see court numbers", () => {
  it("reads an older draft as shown, the server's default", () => {
    expect(spectatorCourtsOf(DEFAULT_LIVE)).toBe(true);
    expect(spectatorCourtsOf({ ...DEFAULT_LIVE, spectatorCourts: false })).toBe(
      false,
    );
  });

  it("is sent only when it changed", () => {
    const same = liveChanges({
      live: DEFAULT_LIVE,
      saved: { ...DEFAULT_LIVE, spectatorCourts: true },
      divisions: [],
      canSetPrizes: true,
    });
    expect(same.spectatorCourts).toBeUndefined();
    expect(hasLiveChanges(same)).toBe(false);
    const hidden = liveChanges({
      live: { ...DEFAULT_LIVE, spectatorCourts: false },
      saved: DEFAULT_LIVE,
      divisions: [],
      canSetPrizes: true,
    });
    expect(hidden.spectatorCourts).toBe(false);
    expect(hasLiveChanges(hidden)).toBe(true);
  });

  it("keeps what Duna holds, and says what each choice does", () => {
    const held = liveFromServer({
      scoreAccess: "anyone_signed_in",
      spectatorCourts: false,
      entry: { event: EVERYONE, divisions: [] },
      prizes: [],
      divisions: [],
    });
    expect(held.spectatorCourts).toBe(false);
    expect(spectatorCourtsWords(true)).toBe(
      "Signed-out visitors will see court numbers. Players and staff always do.",
    );
    expect(spectatorCourtsWords(false)).toBe(
      "Signed-out visitors won't see court numbers. Players and staff always do.",
    );
    expect(
      liveReview({
        live: held,
        divisions: [],
        memberships,
        money: String,
      }).find((line) => line.id === "live.spectatorCourts")?.words,
    ).toContain("don't see court numbers");
  });
});
