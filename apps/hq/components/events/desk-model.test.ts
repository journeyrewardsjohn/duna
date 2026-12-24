import type { PersonRole } from "@duna/core";
import { demoOrganization } from "@duna/core/demo";
import { liveDemoIds } from "@duna/core/demo/live";
import {
  createApiContext,
  createCaller,
  scopesForRoles,
  type ApiActor,
} from "@duna/api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  callAffected,
  callSummary,
  callable,
  canEnd,
  courtCounts,
  courtNumber,
  courtView,
  deskControls,
  deskSync,
  draftSets,
  minutesBehind,
  playedSets,
  playerStatusWords,
  previewWords,
  proposalViews,
  proposalsAffected,
  queueCourts,
  queueWords,
  type DeskData,
  type DeskMatch,
  missingMessageWords,
  missingTeams,
} from "./desk-model";

const now = new Date("2026-07-30T16:50:00.000Z");
const zone = "America/Los_Angeles";

function actor(role: PersonRole, personId: string = liveDemoIds.people[0]) {
  const roles: PersonRole[] = [role];
  return {
    personId,
    displayName: "Test person",
    roles,
    organizationId: demoOrganization.id,
    scopes: [...scopesForRoles(roles)],
    ageBand: "adult",
    isDemo: true,
  } satisfies ApiActor;
}
const api = (who: ApiActor) =>
  createCaller(createApiContext({ actor: who, now, useDemoActor: true }));
const deskFor = (role: PersonRole, personId?: string) =>
  api(actor(role, personId)).operator.live.eventDesk({
    sessionId: liveDemoIds.session,
  });

/** Every key and every string of a value, however deep. */
function everything(value: unknown, out: string[] = []): string[] {
  if (Array.isArray(value)) for (const item of value) everything(item, out);
  else if (value && typeof value === "object") {
    for (const [name, inner] of Object.entries(value)) {
      out.push(name);
      everything(inner, out);
    }
  } else if (typeof value === "string") out.push(value);
  return out;
}
const MONEY =
  /minor|amount|price|\bfee|paid|refund|balance|payout|currency|\$\d/i;

beforeEach(() => {
  vi.stubEnv("DATABASE_URL", "");
  vi.stubEnv("NEXT_PUBLIC_DEMO_MODE", "false");
});
afterEach(() => vi.unstubAllEnvs());

describe("the courts", () => {
  it("draws each court as live, up next or open, with its teams and score", async () => {
    const desk = await deskFor("owner");
    const [one, two] = desk.courts.map((court) => courtView(court, zone));
    expect(two).toMatchObject({
      number: "2",
      look: "live",
      status: { label: "Live, set 2", tone: "live" },
    });
    // The current set's points, not the sets won.
    expect(two!.teams.map((team) => team.score)).toEqual([14, 12]);
    expect(one).toMatchObject({ look: "next", number: "1" });
    expect(one!.teams[1]!.name).toBe("Winner of Semi-final 2");
    expect(one!.teams.every((team) => team.score === undefined)).toBe(true);
    expect(courtCounts([one!, two!])).toBe("1 live, 1 up next");
    expect(courtNumber("Centre Court")).toBe("Centre Court");
  });

  it("says an open court is free, and a delayed one is delayed", async () => {
    const desk = await deskFor("owner");
    const base = desk.courts[0]!;
    expect(courtView({ court: base.court, later: 0 }, zone)).toMatchObject({
      look: "open",
      note: "Free now",
    });
    const delayed = courtView(
      {
        court: base.court,
        later: 2,
        next: { ...base.next!, state: "ready", delayedMinutes: 20 },
      },
      zone,
    );
    expect(delayed.look).toBe("delayed");
    expect(delayed.status).toEqual({ label: "Delayed 20 min", tone: "warn" });
    expect(delayed.note).toContain("2 more after");
  });
});

describe("the queue and proposals", () => {
  const match = (over: Partial<DeskMatch>): DeskMatch =>
    ({
      id: "m1",
      divisionId: "d",
      divisionName: "Men's Open",
      label: "Quarter-final 3",
      bracket: "winners",
      round: 1,
      position: 3,
      state: "ready",
      sideA: { team: { id: "a", name: "Tran / Fisher" } },
      sideB: { team: { id: "b", name: "Okafor / Bell" } },
      ...over,
    }) as DeskMatch;
  const desk = (over: Partial<DeskData>): DeskData =>
    ({
      courts: [
        { court: { id: "c5", name: "Court 5" }, later: 0 },
        {
          court: { id: "c1", name: "Court 1" },
          later: 0,
          now: match({ id: "m0", state: "live", label: "Semi-final 1" }),
        },
      ],
      queue: [],
      proposals: [],
      ...over,
    }) as unknown as DeskData;

  it("says why a match waits, naming the court or the earlier match", () => {
    const blocked = {
      position: 2,
      match: match({}),
      free: false,
      waitingOn: { reason: "team-on-court" as const, matchId: "m0" },
    };
    expect(queueWords(blocked, desk({}), zone)).toBe(
      "A team is still playing on Court 1",
    );
    const free = {
      position: 1,
      match: match({
        scheduledAt: "2026-07-30T22:40:00.000Z",
        court: { id: "c5", name: "Court 5" },
      }),
      free: true,
    };
    expect(queueWords(free, desk({}), zone)).toBe(
      "Ready. Planned 3:40 PM on Court 5",
    );
  });

  it("offers each ready match its own free court, Duna's choice first", () => {
    const entry = (id: string, free = true) => ({
      position: 1,
      match: match({ id }),
      free,
    });
    const open = [
      { id: "c1", name: "Court 1" },
      { id: "c2", name: "Court 2" },
    ];
    const offered = queueCourts(
      [entry("m1"), entry("m2"), entry("m3", false), entry("m4")],
      [{ matchId: "m2", courtId: "c1", courtName: "Court 1" }],
      open,
    );
    expect([...offered].map(([id, court]) => [id, court.name])).toEqual([
      ["m2", "Court 1"],
      ["m1", "Court 2"],
    ]);
    expect(queueCourts([entry("m1")], [], []).size).toBe(0);
  });

  it("turns a proposal into a sentence, why, and who is told", () => {
    const data = desk({
      queue: [{ position: 1, match: match({}), free: true }],
      proposals: [{ matchId: "m1", courtId: "c5", reason: "next-in-queue" }],
    } as Partial<DeskData>);
    const views = proposalViews(data);
    expect(views).toEqual([
      {
        matchId: "m1",
        courtId: "c5",
        courtName: "Court 5",
        words:
          "Send Men's Open · Quarter-final 3 (Tran / Fisher v Okafor / Bell) to Court 5.",
        why: "It is first in the queue and the court is free.",
        players: 2,
      },
    ]);
    expect(proposalsAffected(views)).toContain(
      "1 match moves. The players of 2 teams are told their court",
    );
    // A proposal for a match or court the desk does not hold is dropped.
    expect(
      proposalViews(
        desk({
          proposals: [{ matchId: "gone", courtId: "c5", reason: "planned" }],
        } as Partial<DeskData>),
      ),
    ).toEqual([]);
  });

  it("calls only matches that are ready on a free court, and names who is called", () => {
    const ready = match({ court: { id: "c5", name: "Court 5" } });
    const data = desk({
      courts: [
        { court: { id: "c5", name: "Court 5" }, later: 0, next: ready },
        {
          court: { id: "c6", name: "Court 6" },
          later: 0,
          next: match({ id: "m2", state: "waiting" }),
        },
        {
          court: { id: "c7", name: "Court 7" },
          later: 0,
          next: match({ id: "m3", delayedMinutes: 10 }),
        },
      ],
    } as unknown as Partial<DeskData>);
    expect(callable(data).map((entry) => entry.id)).toEqual(["m1"]);
    expect(callAffected([ready])).toBe(
      'Every player of Tran / Fisher, Okafor / Bell gets "Go to Court 5 now", and the verified guardian of each junior. A junior without one is not sent anything.',
    );
  });

  it("reports a call honestly when push is not set up", () => {
    expect(
      callSummary([
        {
          matchId: "m1",
          callId: "c",
          court: { id: "c5", name: "Court 5" },
          called: 4,
          notices: { sent: 0, notConfigured: 4, skipped: 0 },
        },
      ]),
    ).toBe(
      "4 players called. 4 recorded only: phone notifications aren't available for your club yet.",
    );
  });
});

describe("ending a match", () => {
  it("sends only finished sets and needs both teams", async () => {
    const desk = await deskFor("owner");
    const live = desk.courts[1]!.now!;
    expect(draftSets(live)).toEqual([
      [21, 18],
      [14, 12],
    ]);
    expect(
      playedSets([
        [21, 18],
        [14, 14],
        [0, 0],
      ]),
    ).toEqual([[21, 18]]);
    expect(canEnd(live, [[21, 18]])).toBe(true);
    expect(canEnd(live, [[0, 0]])).toBe(false);
    // The final still waits for a team: no result can be entered.
    expect(canEnd(desk.courts[0]!.next!, [[21, 18]])).toBe(false);
  });

  it("shows what advances before the result is saved", async () => {
    const owner = api(actor("owner"));
    const desk = await owner.operator.live.eventDesk({
      sessionId: liveDemoIds.session,
    });
    const live = desk.courts[1]!.now!;
    const preview = await owner.operator.live.recordMatchResultPreview({
      matchId: live.id,
      result: {
        kind: "score",
        sets: [
          [21, 18],
          [21, 12],
        ],
      },
    });
    const words = previewWords(preview, zone);
    expect(words.headline).toBe(`${live.sideA.team!.name} win ${live.label}.`);
    // The final gets its second team: the downstream change is named.
    expect(words.downstream).toHaveLength(1);
    expect(words.downstream[0]).toContain("Championship");
    expect(words.downstream[0]).toContain(live.sideA.team!.name);
    expect(words.downstream[0]).toContain("Court 1");
    expect(words.blocked).toEqual([]);
    expect(preview.canConfirm).toBe(true);
  });

  it("says why a correction is refused and what it replaces", () => {
    const base = {
      id: "m",
      label: "Semi-final 1",
      sideA: {},
      sideB: {},
    } as unknown as DeskMatch;
    const words = previewWords(
      {
        match: base,
        winner: { id: "a", name: "Ortega / Lim" },
        replaces: { sets: [[17, 21]] },
        downstream: [
          {
            match: { ...base, label: "Final" },
            change: "teams-changed",
            before: { teamA: { id: "b", name: "Haas / Brandt" } },
            after: { teamA: { id: "a", name: "Ortega / Lim" } },
          },
        ],
        blocked: [{ match: { ...base, label: "Final" }, reason: "started" }],
        ratingAlreadyApplied: true,
        canConfirm: false,
        previewHash: "h",
      } as never,
      zone,
    );
    expect(words.headline).toBe("Ortega / Lim now win Semi-final 1.");
    expect(words.downstream[0]).toBe(
      "Final changes from Haas / Brandt v to be decided to Ortega / Lim v to be decided.",
    );
    expect(words.blocked[0]).toContain("Final has already started");
    expect(words.notes.join(" ")).toContain("replaces the result that stands");
    expect(words.notes.join(" ")).toContain("Duna Rating already moved");
  });
});

describe("roles on the desk", () => {
  it("shows no money to anyone: not in the answer, not in the words built from it", async () => {
    for (const role of [
      "owner",
      "manager",
      "coach",
      "front-desk",
      "scorekeeper",
      "accountant",
    ] as const) {
      const desk = await deskFor(role);
      const drawn = [
        ...desk.courts.map((court) => courtView(court, zone)),
        proposalViews(desk),
        desk.queue.map((entry) => queueWords(entry, desk, zone)),
      ];
      expect(
        everything([desk, drawn]).filter((text) => MONEY.test(text)),
        role,
      ).toEqual([]);
    }
  });

  it("gives a coach the whole desk to read and nothing to change", async () => {
    const desk = await deskFor("coach");
    expect(desk.scope).toBe("all");
    expect(deskControls(desk)).toEqual({
      queue: true,
      proposals: false,
      assign: false,
      call: false,
      delay: false,
      result: false,
      search: true,
      autoAssign: false,
    });
    // And the server refuses the change whatever the screen showed.
    await expect(
      api(actor("coach")).operator.live.delayMatch({
        matchId: liveDemoIds.final,
        minutes: 10,
        cascade: false,
        reason: "Testing the guard",
        confirmed: true,
        idempotencyKey: crypto.randomUUID(),
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("gives a scorer only the court of their own match and no controls", async () => {
    const stranger = await deskFor("scorekeeper", crypto.randomUUID());
    expect(stranger.scope).toBe("assigned");
    expect(stranger.courts).toEqual([]);
    expect(deskControls(stranger)).toEqual({
      queue: false,
      proposals: false,
      assign: false,
      call: false,
      delay: false,
      result: false,
      search: false,
      autoAssign: false,
    });
  });

  it("gives an owner every control", async () => {
    expect(Object.values(deskControls(await deskFor("owner")))).toEqual(
      Array(8).fill(true),
    );
  });
});

describe("staying current", () => {
  it("keeps the last answer on screen offline, and says failed only without one", () => {
    const base = { online: true, hasData: true, polling: false, failed: false };
    expect(deskSync(base)).toBe("ready");
    expect(deskSync({ ...base, polling: true })).toBe("updating");
    expect(deskSync({ ...base, online: false, failed: true })).toBe("offline");
    expect(deskSync({ ...base, failed: true })).toBe("failed");
    expect(deskSync({ ...base, hasData: false })).toBe("loading");
    expect(deskSync({ ...base, hasData: false, failed: true })).toBe("failed");
  });

  it("measures how far behind from the free matches whose time has passed", () => {
    const desk = {
      queue: [
        { free: true, match: { scheduledAt: "2026-07-30T16:38:00.000Z" } },
        { free: false, match: { scheduledAt: "2026-07-30T16:00:00.000Z" } },
        { free: true, match: { scheduledAt: "2026-07-30T17:30:00.000Z" } },
      ],
    } as unknown as DeskData;
    expect(minutesBehind(desk, now.getTime())).toBe(12);
    expect(minutesBehind({ queue: [] } as unknown as DeskData, 0)).toBe(0);
  });
});

describe("find a player", () => {
  it("answers where they are in words", () => {
    const court = { id: "c", name: "Court 4" };
    expect(playerStatusWords({ kind: "live", court }, zone)).toEqual({
      label: "On Court 4 now",
      tone: "live",
    });
    expect(
      playerStatusWords(
        { kind: "next", court, scheduledAt: "2026-07-30T22:40:00.000Z" },
        zone,
      ).label,
    ).toBe("Next: 3:40 PM, Court 4");
    expect(playerStatusWords({ kind: "done", place: 3 }, zone).label).toBe(
      "Finished, place 3",
    );
  });

  it("finds a demo player with their court through the staff search", async () => {
    const found = await api(actor("front-desk")).operator.live.eventPlayers({
      sessionId: liveDemoIds.session,
      query: "ma",
    });
    expect(found.results.length).toBeGreaterThan(0);
    expect(everything(found).filter((text) => MONEY.test(text))).toEqual([]);
  });
});

describe("messaging the teams that are not here", () => {
  const team = (index: number, state: "here" | "on-the-way" | "not-yet") =>
    ({
      id: `team-${index}`,
      name: `Team ${index}`,
      state,
      size: 2,
      checkedIn: state === "here" ? 2 : 0,
    }) as Parameters<typeof missingTeams>[0]["teams"][number];
  const division = (teams: ReturnType<typeof team>[]) =>
    ({ id: "d1", name: "Men's Open", teams }) as Parameters<
      typeof missingTeams
    >[0];

  it("is for the teams not here, by id, and says how many", () => {
    const open = division([
      team(1, "here"),
      team(2, "on-the-way"),
      team(3, "not-yet"),
    ]);
    const missing = missingTeams(open);
    expect(missing.map((entry) => entry.id)).toEqual(["team-2", "team-3"]);
    const words = missingMessageWords(open, missing);
    expect(words.teamIds).toEqual(["team-2", "team-3"]);
    expect(words.button).toBe("Message the 2 teams not here");
    expect(words.title).toBe(
      "Draft a check-in message for 2 teams of Men's Open?",
    );
    expect(words.affected).toContain(
      "Only the players of the 2 teams not checked in: Team 2, Team 3.",
    );
    expect(words.affected).toContain(
      "The other teams of Men's Open get nothing.",
    );
    expect(words.affected).toContain("Nothing is sent yet");
  });

  it("says one team in the singular", () => {
    const open = division([team(1, "here"), team(2, "not-yet")]);
    const words = missingMessageWords(open, missingTeams(open));
    expect(words.button).toBe("Message the 1 team not here");
    expect(words.title).toContain("for 1 team of");
  });

  it("drafts at most 64 teams and says the rest are left", () => {
    const many = division(
      Array.from({ length: 70 }, (_, index) => team(index + 1, "not-yet")),
    );
    const words = missingMessageWords(many, missingTeams(many));
    expect(words.teamIds).toHaveLength(64);
    expect(words.affected).toContain("and 58 more");
    expect(words.affected).toContain("6 more teams are missing");
  });
});
