import { describe, expect, it } from "vitest";
import {
  currentStage,
  eventStages,
  goLiveNotifies,
  publishRestates,
  STAGE_ORDER,
  stageIds,
  type StageDivision,
  type StageInput,
} from "./stage-model";

const division = (over: Partial<StageDivision> = {}): StageDivision => ({
  id: "d1",
  name: "Men's Open",
  confirmed: 8,
  seedsFinal: false,
  hasBracket: false,
  drawFinal: false,
  live: false,
  scheduled: 0,
  matchCount: 0,
  ...over,
});
const seeded = { seedsFinal: true, hasBracket: true, drawFinal: true };
const scheduled = { ...seeded, matchCount: 12, scheduled: 12 };

const input = (over: Partial<StageInput> = {}): StageInput => ({
  status: "draft",
  past: false,
  competition: true,
  registrationClosed: false,
  divisions: [division()],
  players: 96,
  entries: 48,
  canChange: true,
  ...over,
});

describe("the stages, in order", () => {
  it("has seven stages for a tournament and five for a simple event", () => {
    expect(stageIds(true)).toEqual(STAGE_ORDER);
    expect(stageIds(false)).toEqual([
      "draft",
      "published",
      "registration-closed",
      "live",
      "finished",
    ]);
  });

  it("walks one stage at a time, each with its one next action", () => {
    const walk: [Partial<StageInput>, string, string][] = [
      [{}, "draft", "publish"],
      [{ status: "registration-open" }, "published", "close-registration"],
      [
        { status: "published", registrationClosed: true },
        "registration-closed",
        "division",
      ],
      [
        {
          status: "published",
          registrationClosed: true,
          divisions: [division(seeded)],
        },
        "seeded",
        "schedule",
      ],
      [
        {
          status: "published",
          registrationClosed: true,
          divisions: [division(scheduled)],
        },
        "scheduled",
        "go-live",
      ],
      [
        {
          status: "live",
          registrationClosed: true,
          divisions: [division({ ...scheduled, live: true })],
        },
        "live",
        "desk",
      ],
      [{ status: "completed", registrationClosed: true }, "finished", "none"],
    ];
    walk.forEach(([over, stage, action], index) => {
      const view = eventStages(input(over));
      expect(view.current, stage).toBe(stage);
      expect(view.action.kind, stage).toBe(action);
      expect(view.summary).toBe(
        `Stage ${index + 1} of 7: ${view.stages[index]!.label}.`,
      );
      expect(view.stages.map((entry) => entry.state)).toEqual([
        ...Array(index).fill("done"),
        "current",
        ...Array(6 - index).fill("upcoming"),
      ]);
    });
  });

  it("never skips a stage: a schedule without closed registration is still Published", () => {
    expect(
      currentStage(
        input({
          status: "registration-open",
          divisions: [division(scheduled)],
        }),
      ),
    ).toBe("published");
    // One division behind holds the whole event back, and is the one named.
    const view = eventStages(
      input({
        status: "published",
        registrationClosed: true,
        divisions: [
          division(scheduled),
          division({ id: "d2", name: "Women's Open", seedsFinal: true }),
        ],
      }),
    );
    expect(view.current).toBe("registration-closed");
    expect(view.action).toEqual({
      kind: "division",
      divisionId: "d2",
      label: "Seed and draw Women's Open",
    });
  });

  it("gives a role that can't change the event no action, and says why", () => {
    const view = eventStages(
      input({ status: "registration-open", canChange: false }),
    );
    expect(view.action.kind).toBe("none");
    expect(view.action.kind === "none" && view.action.why).toContain(
      "Your role can't",
    );
  });

  it("finishes by time as well as by status, but a draft stays a draft", () => {
    expect(currentStage(input({ status: "published", past: true }))).toBe(
      "finished",
    );
    expect(currentStage(input({ status: "draft", past: true }))).toBe("draft");
  });
});

describe("undo rules", () => {
  it("can't undo publishing, and says how to take the event down", () => {
    const { undo } = eventStages(input({ status: "registration-open" }));
    expect(undo.possible).toBe(false);
    expect(undo.words).toContain("cancel it in Settings");
  });

  it("reopens registration only until a division's seeds are final", () => {
    const open = eventStages(
      input({ status: "published", registrationClosed: true }),
    ).undo;
    expect(open).toMatchObject({
      possible: true,
      action: "reopen-registration",
    });
    const locked = eventStages(
      input({
        status: "published",
        registrationClosed: true,
        divisions: [
          division({ seedsFinal: true }),
          division({ id: "d2", name: "Coed B" }),
        ],
      }),
    ).undo;
    expect(locked.possible).toBe(false);
    expect(locked.words).toContain("seeds are final for Men's Open");
    expect(locked.words).not.toContain("Coed B");
  });

  it("lets seeds, the draw and the schedule be redone until the event is live", () => {
    expect(
      eventStages(
        input({
          status: "published",
          registrationClosed: true,
          divisions: [division(seeded)],
        }),
      ).undo,
    ).toMatchObject({ possible: true, tab: "brackets" });
    expect(
      eventStages(
        input({
          status: "published",
          registrationClosed: true,
          divisions: [division(scheduled)],
        }),
      ).undo,
    ).toMatchObject({ possible: true, tab: "schedule" });
  });

  it("can't undo going live, and says how many were told", () => {
    const { undo } = eventStages(
      input({
        status: "live",
        registrationClosed: true,
        divisions: [division({ ...scheduled, live: true })],
      }),
    );
    expect(undo.possible).toBe(false);
    expect(undo.words).toContain("96 players were told");
  });
});

describe("what each confirmation says", () => {
  it("restates what publishing makes public, with fees only when given", () => {
    const lines = publishRestates({
      title: "Golden Hour Open",
      when: "Sat, Dec 5",
      venue: "North Beach",
      divisions: [{ name: "Men's Open", fee: "$80.00" }, { name: "Coed B" }],
      closesAt: "Thu, Dec 3, 6:00 PM",
    });
    expect(lines).toEqual([
      "The public page for Golden Hour Open: Sat, Dec 5, at North Beach.",
      "Men's Open opens for entries at $80.00.",
      "Coed B opens for entries, at the fee you set.",
      "Entries close Thu, Dec 3, 6:00 PM.",
    ]);
    // A role without money never gets an amount in the confirmation.
    expect(
      publishRestates({
        title: "X",
        when: "Sat",
        divisions: [{ name: "Open" }],
      }).join(" "),
    ).not.toMatch(/\$|\d+\.\d\d/);
  });

  it("says who going live tells", () => {
    const words = goLiveNotifies({ players: 96, divisions: 4, matches: 120 });
    expect(words.affected).toContain(
      "96 players get their first court and time",
    );
    expect(words.affected).toContain("verified guardian of each junior");
    expect(words.description).toContain("120 matches in 4 divisions");
    expect(words.description).toContain("can't be undone");
    expect(
      goLiveNotifies({ players: 0, divisions: 1, matches: 1 }).affected,
    ).toBe("Nobody is entered, so nobody is told.");
  });
});
