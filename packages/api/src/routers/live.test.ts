/**
 * Duna Live in demo mode (no database), through the procedures: every
 * procedure answers, and the role and privacy rules hold for owner, manager,
 * coach, front desk, scorekeeper, player, guardian and a signed-out visitor.
 */
import type { PersonRole } from "@duna/core";
import { demoOrganization } from "@duna/core/demo";
import { liveDemoEvent, liveDemoIds } from "@duna/core/demo/live";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApiContext, type ApiActor } from "../context";
import { liveSnapshotSchema } from "../contracts/live";
import { directorExtraScopes, scopesForRoles } from "../role-scopes";
import { createCaller } from "../router";

const now = new Date("2026-07-30T16:50:00.000Z");
const key = () => crypto.randomUUID();

function actor(
  role: PersonRole | "director",
  personId: string = liveDemoIds.people[0],
): ApiActor {
  const roles: PersonRole[] = [role === "director" ? "manager" : role];
  return {
    personId,
    displayName: "Test person",
    roles,
    organizationId: demoOrganization.id,
    scopes:
      role === "director"
        ? [...scopesForRoles(["manager"]), ...directorExtraScopes]
        : [...scopesForRoles(roles)],
    ageBand: "adult",
    isDemo: true,
  };
}
const api = (who?: ApiActor) =>
  createCaller(
    createApiContext({ actor: who, now, useDemoActor: who !== undefined }),
  );

const STAFF = [
  "owner",
  "director",
  "manager",
  "coach",
  "front-desk",
  "scorekeeper",
  "accountant",
] as const;
const sessionId = liveDemoIds.session;
const slug = liveDemoIds.slug;
const score = {
  kind: "score" as const,
  sets: [
    [21, 15],
    [21, 18],
  ] as [number, number][],
};

/** Every key of a JSON value, however deep. */
function keysOf(value: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const item of value) keysOf(item, out);
  else if (value && typeof value === "object") {
    for (const [name, inner] of Object.entries(value)) {
      out.add(name);
      keysOf(inner, out);
    }
  }
  return out;
}
const MONEY =
  /minor|amount|price|fee|paid|refund|balance|payout|currency|cost/i;

beforeEach(() => {
  vi.stubEnv("DATABASE_URL", "");
  vi.stubEnv("NEXT_PUBLIC_DEMO_MODE", "false");
});
afterEach(() => vi.unstubAllEnvs());

describe("the event-day desk", () => {
  it("answers every staff role, with no money field for anyone", async () => {
    for (const role of STAFF) {
      const desk = await api(actor(role)).operator.live.eventDesk({
        sessionId,
      });
      expect(
        [...keysOf(desk)].filter((name) => MONEY.test(name)),
        role,
      ).toEqual([]);
      expect(desk.scope, role).toBe(
        role === "scorekeeper" ? "assigned" : "all",
      );
    }
  });

  it("shows a director the whole day", async () => {
    const desk = await api(actor("director")).operator.live.eventDesk({
      sessionId,
    });
    expect(desk.can).toEqual({
      assignCourts: true,
      recordResults: true,
      callTeams: true,
      delay: true,
      score: true,
    });
    expect(desk.courts.map((court) => court.court.name)).toEqual([
      "Court 1",
      "Court 2",
    ]);
    expect(desk.courts[1]?.now).toMatchObject({
      state: "live",
      score: {
        sets: [
          [21, 18],
          [14, 12],
        ],
      },
    });
    expect(desk.courts[0]?.next).toMatchObject({
      label: "Championship",
      state: "waiting",
      sideA: { team: { name: "Mara Lewis / Theo Park" } },
      sideB: { awaiting: "Winner of Semi-final 2" },
      courtChange: { from: { name: "Court 2" }, to: { name: "Court 1" } },
    });
    expect(desk.counts).toMatchObject({
      matches: 3,
      decided: 1,
      live: 1,
      waiting: 1,
      courtsInUse: 1,
      courtsFree: 1,
    });
  });

  it("shows a scorer only the court of their own match, and nothing to manage", async () => {
    const scorer = actor("scorekeeper", crypto.randomUUID());
    const desk = await api(scorer).operator.live.eventDesk({ sessionId });
    expect(desk.scope).toBe("assigned");
    expect(desk.courts).toEqual([]);
    expect(desk.queue).toEqual([]);
    expect(desk.proposals).toEqual([]);
    expect(desk.can).toEqual({
      assignCourts: false,
      recordResults: false,
      callTeams: false,
      delay: false,
      score: true,
    });
  });

  it("refuses a player and a signed-out visitor", async () => {
    await expect(
      api(actor("player")).operator.live.eventDesk({ sessionId }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      api(actor("guardian")).operator.live.eventDesk({ sessionId }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      api().operator.live.eventDesk({ sessionId }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
});

describe("who may change the day", () => {
  const cases = [
    ["owner", true, true, true, true],
    ["director", true, true, true, true],
    ["manager", true, true, true, false],
    ["coach", false, false, true, false],
    ["front-desk", false, true, false, false],
    ["scorekeeper", false, false, false, false],
    ["accountant", false, false, false, false],
    ["player", false, false, false, false],
    ["guardian", false, false, false, false],
  ] as const;

  it.each(cases)(
    "%s: results %s, courts %s, message entrants %s, change a fee %s",
    async (role, results, courts, message, fee) => {
      const caller = api(actor(role)).operator.live;
      const allowed = async (allowedHere: boolean, call: Promise<unknown>) => {
        if (allowedHere) await expect(call).resolves.toBeDefined();
        else await expect(call).rejects.toMatchObject({ code: "FORBIDDEN" });
      };
      await allowed(
        results,
        caller.recordMatchResultPreview({
          matchId: liveDemoIds.semiTwo,
          result: score,
        }),
      );
      await allowed(
        results,
        caller.recordMatchResult({
          matchId: liveDemoIds.semiTwo,
          result: score,
          previewHash: "reviewed-hash",
          reason: "Paper score sheet",
          confirmed: true,
          idempotencyKey: key(),
        }),
      );
      await allowed(
        results,
        caller.forfeitMatch({
          matchId: liveDemoIds.semiTwo,
          forfeitTeamId: liveDemoIds.teams[2],
          previewHash: "reviewed-hash",
          reason: "Team did not arrive",
          confirmed: true,
          idempotencyKey: key(),
        }),
      );
      await allowed(
        courts,
        caller.assignMatchToCourt({
          matchId: liveDemoIds.final,
          courtId: liveDemoIds.courtTwo,
          reason: "Court 1 is wet",
          confirmed: true,
          idempotencyKey: key(),
        }),
      );
      await allowed(
        courts,
        caller.delayMatch({
          matchId: liveDemoIds.final,
          minutes: 20,
          cascade: false,
          reason: "Running late",
          confirmed: true,
          idempotencyKey: key(),
        }),
      );
      await allowed(
        courts,
        caller.callTeamsToCourt({
          matchId: liveDemoIds.final,
          confirmed: true,
          idempotencyKey: key(),
        }),
      );
      await allowed(
        courts,
        caller.setAutoAssignCourts({
          sessionId,
          enabled: true,
          confirmed: true,
          idempotencyKey: key(),
        }),
      );
      await allowed(
        courts,
        caller.applyCourtProposals({
          sessionId,
          proposals: [
            { matchId: liveDemoIds.final, courtId: liveDemoIds.courtTwo },
          ],
          confirmed: true,
          idempotencyKey: key(),
        }),
      );
      await allowed(
        courts,
        caller.resolveDivision({
          divisionId: liveDemoIds.division,
          idempotencyKey: key(),
        }),
      );
      // Reading the day: every staff role, nobody else.
      const staffRole = role !== "player" && role !== "guardian";
      await allowed(staffRole, caller.courtProposals({ sessionId }));
      await allowed(staffRole, caller.eventPlayers({ sessionId, query: "ma" }));
      await allowed(
        message,
        caller.messageEntrants({ sessionId, text: "Courts open at 8." }),
      );
      await allowed(
        fee,
        caller.changeDivisionFeePreview({
          divisionId: liveDemoIds.division,
          entryFeeMinor: 6000,
        }),
      );
      await allowed(
        fee,
        caller.changeDivisionFee({
          divisionId: liveDemoIds.division,
          entryFeeMinor: 6000,
          previewHash: "reviewed-hash",
          reason: "Sponsor covered part of the fee",
          confirmed: true,
          idempotencyKey: key(),
        }),
      );
    },
  );

  it("needs the confirmation and a reason", async () => {
    const caller = api(actor("owner")).operator.live;
    await expect(
      caller.assignMatchToCourt({
        matchId: liveDemoIds.final,
        courtId: liveDemoIds.courtTwo,
        reason: "Court 1 is wet",
        confirmed: false as unknown as true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      caller.delayMatch({
        matchId: liveDemoIds.final,
        minutes: 20,
        cascade: false,
        reason: "",
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});

describe("a result preview", () => {
  it("says who goes where before anything is saved", async () => {
    const preview = await api(
      actor("director"),
    ).operator.live.recordMatchResultPreview({
      matchId: liveDemoIds.semiTwo,
      result: score,
    });
    expect(preview.winner.name).toBe("Noa Williams / Kai Ortega");
    expect(preview.canConfirm).toBe(true);
    expect(preview.downstream).toHaveLength(1);
    expect(preview.downstream[0]).toMatchObject({
      change: "teams-changed",
      match: { label: "Championship", state: "ready" },
      before: { teamA: { name: "Mara Lewis / Theo Park" } },
      after: {
        teamA: { name: "Mara Lewis / Theo Park" },
        teamB: { name: "Noa Williams / Kai Ortega" },
      },
    });
    await expect(
      api(actor("director")).operator.live.recordMatchResultPreview({
        matchId: liveDemoIds.semiTwo,
        result: {
          kind: "score",
          sets: [
            [21, 15],
            [15, 21],
          ],
        },
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("messageEntrants returns a review and never says it sent", async () => {
    const review = await api(actor("manager")).operator.live.messageEntrants({
      sessionId,
      text: "Courts open at 8.",
    });
    expect(review.sent).toBe(false);
  });

  it("a fee change says who paid what and moves no money", async () => {
    const preview = await api(
      actor("director"),
    ).operator.live.changeDivisionFeePreview({
      divisionId: liveDemoIds.division,
      entryFeeMinor: 6000,
    });
    expect(preview.totals).toEqual({
      paidEntrants: 2,
      overpaidMinor: 4000,
      underpaidMinor: 0,
    });
    const changed = await api(
      actor("director"),
    ).operator.live.changeDivisionFee({
      divisionId: liveDemoIds.division,
      entryFeeMinor: 6000,
      previewHash: preview.previewHash,
      reason: "Sponsor covered part of the fee",
      confirmed: true,
      idempotencyKey: key(),
    });
    expect(changed).toMatchObject({
      moneyMoved: false,
      toSettle: { overpaidEntrants: 2, overpaidMinor: 4000 },
    });
  });
});

describe("a player's day", () => {
  it("answers the entrant with their next match and where each result leads", async () => {
    const day = await api(actor("player")).player.live.eventDay({ sessionId });
    expect(day.person.name).toBe("Mara Lewis");
    expect(day.next).toMatchObject({
      label: "Championship",
      court: { name: "Court 1" },
      scheduledAt: "2026-07-30T17:30:00.000Z",
      sideB: { awaiting: "Winner of Semi-final 2" },
    });
    const entry = day.entries[0]!;
    expect(entry.matches.map((match) => match.state)).toEqual([
      "decided",
      "waiting",
    ]);
    expect(entry.path).toMatchObject({
      status: "playing",
      next: {
        matchId: liveDemoIds.final,
        ifWin: { outcome: { kind: "champion" } },
        ifLose: { outcome: { kind: "place", place: 2, tied: false } },
      },
    });
    expect([...keysOf(day)].filter((name) => MONEY.test(name))).toEqual([]);
  });

  it("is refused to a signed-out visitor and never reaches another event", async () => {
    await expect(
      api().player.live.eventDay({ sessionId }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(
      api(actor("player")).player.live.eventDay({
        sessionId: crypto.randomUUID(),
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("lets a signed-in person follow, hide and open a call", async () => {
    const player = api(actor("player")).player.live;
    await expect(
      player.followTeam({ sessionId, teamId: liveDemoIds.teams[1] }),
    ).resolves.toEqual({ teamIds: [liveDemoIds.teams[1]] });
    await expect(
      player.setHideFromEventSearch({ hidden: true }),
    ).resolves.toEqual({ hideFromEventSearch: true });
    await expect(
      player.openCourtCall({ callId: liveDemoIds.call }),
    ).resolves.toEqual({ opened: true });
    await expect(
      api().player.live.followTeam({ sessionId, teamId: liveDemoIds.teams[1] }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
});

describe("public search and pages (signed out)", () => {
  it("finds a player by first name, last name or team, with their court", async () => {
    const byFirst = await api().public.live.eventPlayers({ slug, query: "ma" });
    expect(byFirst.results).toEqual([
      expect.objectContaining({
        kind: "player",
        name: "Mara Lewis",
        team: expect.objectContaining({ name: "Mara Lewis / Theo Park" }),
        status: expect.objectContaining({
          kind: "waiting",
          court: { id: liveDemoIds.courtOne, name: "Court 1" },
        }),
      }),
    ]);
    const byLast = await api().public.live.eventPlayers({ slug, query: "wil" });
    expect(byLast.results.map((hit) => hit.name)).toEqual(["Noa Williams"]);
    expect(byLast.results[0]?.status).toMatchObject({ kind: "live" });
  });

  it("shows a junior as first name and last initial, with no photo, and never by surname", async () => {
    const byFirst = await api().public.live.eventPlayers({ slug, query: "ju" });
    expect(byFirst.results).toHaveLength(1);
    expect(byFirst.results[0]).toMatchObject({
      name: "Juno R.",
      team: { name: "Juno R. / Sam C." },
    });
    expect(byFirst.results[0]).not.toHaveProperty("avatarUrl");
    expect(JSON.stringify(byFirst)).not.toContain("Reyes");
    const bySurname = await api().public.live.eventPlayers({
      slug,
      query: "rey",
    });
    expect(bySurname.results).toEqual([]);
    // Staff find the same junior by surname, with the full name.
    const staff = await api(actor("front-desk")).operator.live.eventPlayers({
      sessionId,
      query: "rey",
    });
    expect(staff.results.map((hit) => [hit.name, hit.junior])).toEqual([
      ["Juno Reyes", true],
    ]);
  });

  it("does not find a hidden player by name: their team still shows", async () => {
    // "Kai" is in the public team name, so the team is found: never Kai.
    const hidden = await api().public.live.eventPlayers({ slug, query: "kai" });
    expect(hidden.results.map((hit) => hit.kind)).toEqual(["team"]);
    expect(JSON.stringify(hidden)).not.toContain("playerKey");
    const team = await api().public.live.eventPlayers({ slug, query: "ort" });
    expect(team.results).toEqual([
      expect.objectContaining({
        kind: "team",
        name: "Noa Williams / Kai Ortega",
      }),
    ]);
    expect(team.results[0]).not.toHaveProperty("playerKey");
  });

  it("never returns a person id, contact detail or money", async () => {
    const all = await Promise.all(
      ["ma", "th", "no", "an", "le", "ju", "sa"].map((query) =>
        api().public.live.eventPlayers({ slug, query }),
      ),
    );
    const text = JSON.stringify(all);
    for (const personId of liveDemoIds.people)
      expect(text).not.toContain(personId);
    const names = keysOf(all);
    for (const banned of ["personId", "email", "phone", "handle", "birthDate"])
      expect(names.has(banned)).toBe(false);
    expect([...names].filter((name) => MONEY.test(name))).toEqual([]);
  });

  it("opens a player's day from the search result, and refuses a hidden one", async () => {
    const found = await api().public.live.eventPlayers({ slug, query: "ana" });
    const day = await api().public.live.eventPlayerDay({
      slug,
      subject: { kind: "player", playerKey: found.results[0]!.playerKey! },
    });
    expect(day.person.name).toBe("Ana Lim");
    expect(day.next).toMatchObject({
      state: "live",
      court: { name: "Court 2" },
    });
    expect(day.entries[0]?.path?.next).toMatchObject({
      ifWin: {
        outcome: {
          kind: "match",
          match: {
            label: "Championship",
            court: { name: "Court 1" },
            opponent: { team: { name: "Mara Lewis / Theo Park" } },
          },
        },
        then: {
          ifWin: { kind: "champion" },
          ifLose: { kind: "place", place: 2, tied: false },
        },
      },
      ifLose: { outcome: { kind: "place", place: 3, tied: true } },
    });
    const kai = liveDemoEvent.divisions[0].teams[1];
    const hiddenKey = `${kai.id}.${[...kai.memberIds].sort().indexOf(liveDemoIds.people[3])}`;
    await expect(
      api().public.live.eventPlayerDay({
        slug,
        subject: { kind: "player", playerKey: hiddenKey },
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    const team = await api().public.live.eventPlayerDay({
      slug,
      subject: { kind: "team", teamId: kai.id },
    });
    expect(team.person.name).toBe("Noa Williams / Kai Ortega");
  });

  it("serves a snapshot once and then only says nothing changed", async () => {
    const first = await api().public.live.snapshot({ slug });
    expect(liveSnapshotSchema.parse(first).changed).toBe(true);
    if (!first.changed) throw new Error("expected a snapshot");
    expect(first.divisions[0]?.matches).toHaveLength(3);
    expect(first.courts.map((court) => court.court.name)).toEqual([
      "Court 1",
      "Court 2",
    ]);
    const again = await api().public.live.snapshot({
      slug,
      version: first.version,
    });
    expect(again).toEqual({ changed: false, version: first.version });
    await expect(
      api().public.live.snapshot({ slug: "no-such-event" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
