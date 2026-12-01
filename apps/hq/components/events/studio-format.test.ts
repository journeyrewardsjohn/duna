import { describe, expect, it } from "vitest";
import {
  choiceOf,
  DIVISION_TEMPLATES,
  divisionFromTemplate,
  formatPreview,
  limitsWords,
  poolSizes,
  previewMatches,
  sharedChoice,
  withChoice,
} from "./studio-format";
import {
  newDivision,
  teamKob,
  withFormat,
  withKobEntry,
  type StudioDivision,
} from "./studio-model";

const division = (change: Partial<StudioDivision> = {}): StudioDivision => ({
  ...newDivision("tournament", "Open"),
  ...change,
});
const pools = (
  teams: number,
  format: StudioDivision["format"],
  perPool = 4,
  advancing = 2,
) =>
  division({
    maximumTeams: teams,
    format,
    poolPlay: {
      enabled: true,
      teamsPerPool: perPool,
      teamsAdvancing: advancing,
      format: "full",
    },
  });
const knockout = (teams: number, format: StudioDivision["format"]) =>
  division({
    maximumTeams: teams,
    format,
    poolPlay: {
      enabled: false,
      teamsPerPool: 4,
      teamsAdvancing: 2,
      format: "full",
    },
  });

describe("the format cards", () => {
  it("reads a division's stored format as one of four cards", () => {
    expect(choiceOf(pools(16, "single-elimination"))).toBe("pools");
    expect(choiceOf(pools(16, "double-elimination-true"))).toBe("pools");
    expect(choiceOf(knockout(16, "single-elimination"))).toBe("single");
    expect(choiceOf(knockout(16, "double-elimination-crossover"))).toBe(
      "double",
    );
    expect(choiceOf(withFormat(division(), "kob-qob"))).toBe("kob");
  });

  it("changes only the fields the model already has", () => {
    const single = withChoice(pools(16, "double-elimination-true"), "single");
    expect(single.format).toBe("single-elimination");
    expect(single.poolPlay.enabled).toBe(false);
    // The pool numbers stay for when pools come back.
    expect(single.poolPlay.teamsPerPool).toBe(4);
    const double = withChoice(single, "double");
    expect(double.format).toBe("double-elimination-true");
    expect(
      withChoice(knockout(8, "double-elimination-crossover"), "double").format,
    ).toBe("double-elimination-crossover");
    const kob = withChoice(double, "kob");
    expect(kob.format).toBe("kob-qob");
    expect(kob.teamFormat).toBe("solo");
    expect(kob.priceBasis).toBe("per-person");
    const back = withChoice(kob, "pools");
    expect(back.format).toBe("single-elimination");
    expect(back.poolPlay.enabled).toBe(true);
    expect(back.teamFormat).toBe("doubles");
    expect(back.priceBasis).toBe("per-team");
  });

  it("leaves a division whose draw exists as it is", () => {
    const locked = {
      ...pools(16, "single-elimination"),
      competitionLocked: true,
    };
    expect(withChoice(locked, "kob")).toBe(locked);
  });

  it("says when divisions differ", () => {
    expect(sharedChoice([])).toBeUndefined();
    expect(
      sharedChoice([
        pools(8, "single-elimination"),
        pools(16, "single-elimination"),
      ]),
    ).toBe("pools");
    expect(
      sharedChoice([
        pools(8, "single-elimination"),
        knockout(8, "single-elimination"),
      ]),
    ).toBe("mixed");
  });
});

describe("what a format means for a full field", () => {
  it("pool play into a bracket: the owner's sentence", () => {
    const preview = formatPreview(pools(16, "single-elimination"));
    // 4 pools of 4 play 6 matches each; 8 teams knock out in 7.
    expect(preview.matches).toBe(24 + 7);
    expect(preview.decider).toBe(false);
    expect(preview.sentence).toBe(
      "16 teams → 4 pools of 4 → top 2 advance → 8-team bracket. About 31 matches.",
    );
  });

  it("pools that do not divide evenly differ by one", () => {
    expect(poolSizes(18, 4)).toEqual([4, 4, 4, 3, 3]);
    expect(poolSizes(7, 4)).toEqual([4, 3]);
    const preview = formatPreview(pools(18, "single-elimination"));
    // 3 pools of 4 (6 each) and 2 of 3 (3 each); 10 through, 9 matches.
    expect(preview.matches).toBe(18 + 6 + 9);
    expect(preview.parts[1]).toBe("5 pools of 3 or 4");
  });

  it("pools into double elimination: 2n - 2, with the decider only if needed", () => {
    const preview = formatPreview(pools(16, "double-elimination-true"));
    expect(preview.matches).toBe(24 + 14);
    expect(preview.decider).toBe(true);
    expect(preview.sentence).toBe(
      "16 teams → 4 pools of 4 → top 2 advance → 8-team double elimination. About 38 matches, one more if the final needs a decider.",
    );
    expect(
      formatPreview(pools(16, "double-elimination-crossover")).decider,
    ).toBe(false);
  });

  it("a pool with one team through has no bracket", () => {
    const preview = formatPreview(pools(4, "single-elimination", 4, 1));
    expect(preview.matches).toBe(6);
    expect(preview.parts.at(-1)).toBe("the pool decides it");
  });

  it("single elimination: n - 1 matches, byes named", () => {
    for (const teams of [2, 3, 5, 8, 13, 16, 32]) {
      expect(formatPreview(knockout(teams, "single-elimination")).matches).toBe(
        teams - 1,
      );
    }
    expect(formatPreview(knockout(13, "single-elimination")).sentence).toBe(
      "13 teams → 4 rounds of knockout (3 byes) → 1 champion. About 12 matches.",
    );
  });

  it("double elimination: 2n - 2 for every field size", () => {
    for (const teams of [3, 4, 5, 6, 7, 8, 12, 16, 24]) {
      const all = previewMatches(knockout(teams, "double-elimination-true"));
      expect(all.filter((match) => !match.ifNecessary)).toHaveLength(
        2 * teams - 2,
      );
      expect(all.filter((match) => match.ifNecessary)).toHaveLength(1);
      expect(
        previewMatches(knockout(teams, "double-elimination-crossover")),
      ).toHaveLength(2 * teams - 2);
    }
    // A field of two is one final (the draw engine's rule).
    expect(previewMatches(knockout(2, "double-elimination-true"))).toHaveLength(
      1,
    );
  });

  it("every later match waits on the matches that feed it", () => {
    const all = previewMatches(pools(8, "single-elimination"));
    const ids = new Set(all.map((match) => match.id));
    expect(ids.size).toBe(all.length);
    for (const match of all) {
      for (const dependency of match.dependsOn) {
        expect(ids.has(dependency)).toBe(true);
      }
    }
    const final = all.at(-1)!;
    expect(final.stage).toBe("bracket");
    expect(final.dependsOn).toHaveLength(2);
    // Pool matches wait on nothing and name real seeds.
    expect(all[0]).toMatchObject({ stage: "pool", dependsOn: [] });
  });

  it("King / Queen of the Beach: rounds in words, games counted from the rounds", () => {
    const individuals = withFormat(division({ maximumTeams: 16 }), "kob-qob");
    const preview = formatPreview(individuals);
    expect(preview.sentence).toBe(
      "16 players → Round 1: 4 pools of 4, 8 go through → Final: 2 pools of 4, 1 winner. About 18 games.",
    );
    const teams = withKobEntry(individuals, "team");
    expect(teams.kob).toEqual(
      expect.objectContaining({ entryMode: teamKob().entryMode }),
    );
    const timed = formatPreview(teams);
    expect(timed.matches).toBe(3);
    expect(timed.sentence).toContain("15 minutes on the clock");
    expect(previewMatches(teams).every((match) => match.minutes === 15)).toBe(
      true,
    );
  });

  it("too few to play says so", () => {
    expect(formatPreview(knockout(1, "single-elimination")).sentence).toBe(
      "1 team: too few to play.",
    );
  });
});

describe("division templates", () => {
  it("offers the common divisions and never a fee", () => {
    expect(DIVISION_TEMPLATES.map((template) => template.name)).toEqual([
      "Men's Open",
      "Women's Open",
      "Coed AA",
      "Coed B",
      "Juniors 18U",
      "Juniors 16U",
      "Juniors 14U",
      "Juniors 12U",
    ]);
    for (const template of DIVISION_TEMPLATES) {
      const made = divisionFromTemplate("tournament", template);
      expect(made.feeMinor).toBeNull();
      expect(made.name).toBe(template.name);
    }
  });

  it("sets who can enter, and an age limit for juniors", () => {
    const [mens, womens, , , u18] = DIVISION_TEMPLATES;
    expect(divisionFromTemplate("tournament", mens!).gender).toBe("mens");
    expect(divisionFromTemplate("tournament", womens!).gender).toBe("womens");
    const juniors = divisionFromTemplate("tournament", u18!);
    expect(juniors.age).toEqual({ enabled: true, minimum: 0, maximum: 18 });
    expect(limitsWords(juniors)).toBe("Ages 18 and under");
    expect(limitsWords(division())).toBe("Anyone");
    expect(
      limitsWords(
        division({ rating: { enabled: true, minimum: 3, maximum: 6 } }),
      ),
    ).toBe("Sand Rating 3 to 6");
  });

  it("plays like the event's first division, with its own key and no entries", () => {
    const model = {
      ...pools(24, "single-elimination", 6, 3),
      id: "11111111-1111-4111-8111-111111111111",
      entered: 9,
      paid: 4,
      competitionLocked: true,
      feeMinor: 8_000,
    };
    const made = divisionFromTemplate(
      "tournament",
      DIVISION_TEMPLATES[1]!,
      model,
    );
    expect(made.key).not.toBe(model.key);
    expect(made.id).toBeUndefined();
    expect(made).toMatchObject({
      format: "single-elimination",
      maximumTeams: 24,
      poolPlay: { enabled: true, teamsPerPool: 6, teamsAdvancing: 3 },
      entered: 0,
      paid: 0,
      competitionLocked: false,
      feeMinor: null,
    });
  });
});
