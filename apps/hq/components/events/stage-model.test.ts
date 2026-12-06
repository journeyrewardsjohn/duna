import { describe, expect, it } from "vitest";
import {
  currentStage,
  eventMoreItems,
  eventStages,
  goLiveNotifies,
  publishRestates,
  publishScheduleWords,
  scheduleDivisionWords,
  schedulePublishedWords,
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

describe("finishing, confirming, reopening and unpublishing (H-LIVE-2)", () => {
  const live = (overrides: Partial<StageInput> = {}) =>
    eventStages(
      input({
        status: "live",
        registrationClosed: true,
        divisions: [division({ live: true })],
        phase: "live",
        canResults: true,
        ...overrides,
      }),
    );

  it("a live event offers Finish event to people who record results", () => {
    expect(live().current).toBe("live");
    expect(live().more).toEqual(["finish"]);
    expect(live({ canResults: false }).more).toEqual([]);
  });

  it("stays live past its planned end until a person finishes it", () => {
    expect(live({ past: true }).current).toBe("live");
    expect(live({ past: true, phase: undefined }).current).toBe("finished");
  });

  it("finished with results open: Confirm results is the next action", () => {
    const view = live({ status: "completed", phase: "finished" });
    expect(view.current).toBe("finished");
    expect(view.action).toEqual({ kind: "confirm-results" });
    expect(view.undo.possible).toBe(true);
    expect(view.stages.at(-1)?.detail).toContain("Results are open");
    const coach = live({
      status: "completed",
      phase: "finished",
      canResults: false,
    });
    expect(coach.action).toMatchObject({ kind: "none" });
    expect(coach.action.kind === "none" && coach.action.why).toContain(
      "can't confirm results",
    );
  });

  it("confirmed: only the owner can reopen", () => {
    const owner = live({
      status: "completed",
      phase: "confirmed",
      canReopen: true,
    });
    expect(owner.action).toEqual({ kind: "none" });
    expect(owner.more).toEqual(["reopen"]);
    expect(owner.undo.possible).toBe(true);
    const manager = live({ status: "completed", phase: "confirmed" });
    expect(manager.more).toEqual([]);
    expect(manager.undo).toMatchObject({ possible: false });
    expect(manager.undo.words).toContain("Only the club's owner");
  });

  it("a published event nobody entered can be unpublished", () => {
    const nobody = {
      status: "published",
      players: 0,
      entries: 0,
      divisions: [division({ confirmed: 0 })],
    };
    const empty = eventStages(input(nobody));
    expect(empty.more).toEqual(["unpublish"]);
    expect(empty.undo.possible).toBe(true);
    expect(eventStages(input({ ...nobody, players: 2 })).more).toEqual([]);
    // A team waiting to be confirmed is an entry.
    expect(eventStages(input({ ...nobody, teams: 5 })).more).toEqual([]);
    expect(eventStages(input({ ...nobody, canChange: false })).more).toEqual(
      [],
    );
  });
});

describe("publishing the schedule before going live", () => {
  const ready = {
    status: "published",
    registrationClosed: true,
    divisions: [division(scheduled)],
  };

  it("is offered once the event is scheduled, and Go live stays the next action", () => {
    const view = eventStages(input(ready));
    expect(view.current).toBe("scheduled");
    expect(view.action).toEqual({ kind: "go-live" });
    expect(view.more).toEqual(["publish-schedule"]);
    expect(view.undo.words).toContain("publish the schedule");
    // Not before every match has a court and a time, and not once live.
    expect(
      eventStages(input({ ...ready, divisions: [division(seeded)] })).more,
    ).toEqual([]);
    expect(
      eventStages(
        input({
          ...ready,
          status: "live",
          divisions: [division({ ...scheduled, live: true })],
        }),
      ).more,
    ).toEqual([]);
  });

  it("is not offered to a role that can't change the event", () => {
    expect(eventStages(input({ ...ready, canChange: false })).more).toEqual([]);
  });

  it("once published, the header says so and it can't be undone", () => {
    const at = "2026-12-05T14:00:00.000Z";
    const view = eventStages(input({ ...ready, schedulePublishedAt: at }));
    expect(view.schedulePublishedAt).toBe(at);
    expect(view.more).toEqual([]);
    expect(view.action).toEqual({ kind: "go-live" });
    expect(view.undo.possible).toBe(false);
    expect(view.undo.words).toContain("each entered player was told once");
    expect(
      view.stages.find((stage) => stage.id === "scheduled")?.detail,
    ).toContain("The schedule is published");
  });

  it("says the counts per division as the server gave them", () => {
    const row = { id: "d1", name: "Men's Open" };
    expect(
      scheduleDivisionWords({
        ...row,
        matches: 12,
        scheduled: 12,
        withCourt: 12,
      }),
    ).toBe("12 matches · all with a time · all with a court");
    expect(
      scheduleDivisionWords({
        ...row,
        matches: 12,
        scheduled: 9,
        withCourt: 4,
      }),
    ).toBe("12 matches · 9 with a time · 4 with a court");
    expect(
      scheduleDivisionWords({ ...row, matches: 0, scheduled: 0, withCourt: 0 }),
    ).toBe("No matches yet");
  });

  it("says who is told, and why it can't be published", () => {
    const preview = {
      phase: "upcoming" as const,
      divisions: [],
      blockers: [],
      peopleTold: 96,
      canPublish: true,
    };
    const words = publishScheduleWords(preview);
    expect(words.state).toBe("ready");
    expect(words.told).toContain("96 people are told once");
    expect(words.sees).toContain("Spectators see court numbers");
    expect(publishScheduleWords({ ...preview, peopleTold: 0 }).told).toBe(
      "Nobody is entered, so nobody is told.",
    );
    expect(
      publishScheduleWords({
        ...preview,
        canPublish: false,
        blockers: ["Men's Open: schedule all 12 matches (9 ready)."],
      }).state,
    ).toBe("blocked");
    expect(
      publishScheduleWords({ ...preview, phase: "live", canPublish: false })
        .state,
    ).toBe("live");
    expect(
      publishScheduleWords({
        ...preview,
        publishedAt: "2026-12-05T14:00:00.000Z",
        canPublish: false,
      }).state,
    ).toBe("published");
  });

  it("says what was sent, and what was only recorded", () => {
    expect(
      schedulePublishedWords({
        alreadyPublished: false,
        notices: { sent: 90, notConfigured: 6, skipped: 0 },
      }),
    ).toBe(
      "The schedule is published. 90 notices sent. 6 recorded only: phone notifications aren't available for your club yet.",
    );
    expect(
      schedulePublishedWords({
        alreadyPublished: true,
        notices: { sent: 0, notConfigured: 0, skipped: 0 },
      }),
    ).toContain("already published");
  });
});

describe("the same steps from a menu", () => {
  const liveNow = {
    status: "live",
    registrationClosed: true,
    phase: "live" as const,
    divisions: [division({ ...scheduled, live: true })],
  };

  it("offers what the header offers, to the roles the header offers it to", () => {
    expect(eventMoreItems(undefined)).toEqual([]);
    expect(
      eventMoreItems(eventStages(input({ ...liveNow, canResults: true }))),
    ).toEqual(["finish"]);
    // A role that may not record results has nothing to finish.
    expect(eventMoreItems(eventStages(input(liveNow)))).toEqual([]);
    expect(
      eventMoreItems(
        eventStages(input({ ...liveNow, phase: "finished", canResults: true })),
      ),
    ).toEqual(["confirm"]);
    expect(
      eventMoreItems(
        eventStages(
          input({
            ...liveNow,
            status: "completed",
            phase: "confirmed",
            canReopen: true,
          }),
        ),
      ),
    ).toEqual(["reopen"]);
    expect(
      eventMoreItems(
        eventStages(
          input({
            status: "published",
            players: 0,
            entries: 0,
            divisions: [division({ confirmed: 0 })],
          }),
        ),
      ),
    ).toEqual(["unpublish"]);
    expect(
      eventMoreItems(
        eventStages(
          input({
            status: "published",
            registrationClosed: true,
            divisions: [division(scheduled)],
          }),
        ),
      ),
    ).toEqual(["publish-schedule"]);
  });
});
