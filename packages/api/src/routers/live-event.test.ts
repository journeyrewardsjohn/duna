/**
 * LIVE-API-2 in demo mode (no database), through the procedures: every new
 * procedure answers from the demo events, and every new state can be seen:
 * a scorekeeper on two courts, a corrected result with a replay choice
 * pending, a members-only division, a prize division, and a second event
 * that is finished and confirmed.
 */
import type { PersonRole } from "@duna/core";
import { demoOrganization, demoPlayer } from "@duna/core/demo";
import { describe, expect, it } from "vitest";
import { createApiContext, type ApiActor } from "../context";
import { directorExtraScopes, scopesForRoles } from "../role-scopes";
import { createCaller } from "../router";
import { liveDemoClassicIds } from "../services/live/demo-classic";
import { liveDemoDayIds } from "../services/live/demo-day";

const now = new Date("2026-11-30T18:04:00.000Z");
const key = () => crypto.randomUUID();

function staff(role: PersonRole | "director"): ApiActor {
  const roles: PersonRole[] = [role === "director" ? "manager" : role];
  return {
    personId: liveDemoDayIds.staff,
    displayName: "Dana Okafor",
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
const player: ApiActor = {
  personId: demoPlayer.id,
  displayName: "Demo Player",
  organizationId: undefined,
  roles: ["player"],
  scopes: [...scopesForRoles(["player"])],
  ageBand: "adult",
  isDemo: true,
};
const api = (who?: ApiActor) =>
  createCaller(
    createApiContext({ actor: who, now, useDemoActor: who !== undefined }),
  );
const day = liveDemoDayIds;
const classic = liveDemoClassicIds;

async function snapshotOf(slug: string) {
  const snapshot = await api().public.live.snapshot({ slug });
  if (!snapshot.changed) throw new Error("expected a snapshot");
  return snapshot;
}

describe("the demo day: scorekeepers", () => {
  it("has a scorekeeper on two courts, named by capacity, with the points", async () => {
    const snapshot = await snapshotOf(day.slug);
    const scored = snapshot.divisions
      .flatMap((division) => division.matches)
      .filter((match) => match.scorekeeper);
    expect(
      scored
        .map((match) => [match.court?.name, match.scorekeeper?.capacity])
        .sort(),
    ).toEqual([
      ["Court 4", "staff"],
      ["Court 7", "entrant"],
    ]);
    for (const match of scored) {
      expect(match.state).toBe("live");
      expect(match.points).toMatchObject({ entries: expect.any(Number) });
      expect(match.activity?.kind).toBe("scorekeeper-started");
      // Staff-only details do not reach the public.
      expect(match.scorekeeper).not.toHaveProperty("surface");
    }
    const court4 = scored.find((match) => match.court?.name === "Court 4")!;
    expect(court4.scorekeeper).toEqual({
      displayName: "Dana Okafor",
      capacity: "staff",
    });
    // The score sheet says who holds the match, and why this person may not.
    const sheet = await api(player).player.live.scoring.state({
      matchId: court4.id,
    });
    if (!sheet.changed) throw new Error("expected the sheet");
    expect(sheet.claim).toMatchObject({
      allowed: false,
      refusal: "taken",
      heldBy: { displayName: "Dana Okafor", capacity: "staff" },
    });
    expect(sheet.score.sets.map((set) => [set.a, set.b])).toEqual([
      [21, 19],
      [12, 14],
    ]);
    expect(
      await api(player).player.live.scoring.state({
        matchId: court4.id,
        version: sheet.version,
      }),
    ).toEqual({ changed: false, version: sheet.version });
    const watch = await api().public.live.matchScoring({ matchId: court4.id });
    if (!watch.changed) throw new Error("expected the match");
    expect(watch.points.length).toBeGreaterThan(0);
    // A change answers with what it would have done and saves nothing.
    expect(
      await api(staff("director")).operator.live.takeOverScoring({
        matchId: court4.id,
        deviceId: "hq-browser",
        surface: "hq",
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).toMatchObject({ capacity: "staff", surface: "hq", replaced: true });
    expect(
      await api(player).player.live.scoring.heartbeat({
        matchId: court4.id,
        deviceId: "phone-1",
      }),
    ).toMatchObject({ scorekeeper: true });
  });
});

describe("the demo day: a corrected result with a replay choice pending", () => {
  it("marks the corrected match publicly and asks the director to replay the final or let it stand", async () => {
    const snapshot = await snapshotOf(day.slug);
    const men = snapshot.divisions.find((division) => division.id === day.men)!;
    expect(men.name).toBe("Men's Open");
    const [semiOne, , final] = men.matches;
    expect(semiOne!.corrected).toMatchObject({ afterPlay: false });
    expect(semiOne!.activity?.kind).toBe("result-corrected");
    expect(final!.state).toBe("decided");
    expect(men.championTeamId).toBeDefined();
    // The division was played out before the day's courts: it holds none now.
    expect(
      snapshot.courts.flatMap((court) => [court.now?.id, court.next?.id]),
    ).not.toContain(final!.id);
    const director = api(staff("director")).operator.live;
    const result = {
      kind: "score" as const,
      sets: [
        [18, 21],
        [19, 21],
      ] as [number, number][],
    };
    const preview = await director.correctMatchResultPreview({
      matchId: semiOne!.id,
      result,
    });
    expect(preview).toMatchObject({ winnerChanged: true, canApply: false });
    expect(
      preview.needsChoice.map((entry) => [entry.match.id, entry.played]),
    ).toEqual([[final!.id, "played"]]);
    await expect(
      director.correctMatchResult({
        matchId: semiOne!.id,
        result,
        choices: [],
        previewHash: preview.previewHash,
        reason: "The teams were entered the wrong way round",
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    for (const choice of ["replay", "stand"] as const) {
      const chosen = await director.correctMatchResultPreview({
        matchId: semiOne!.id,
        result,
        choices: [{ matchId: final!.id, choice }],
      });
      expect(chosen).toMatchObject({ canApply: true, needsChoice: [] });
      expect(
        chosen.downstream.find((entry) => entry.match.id === final!.id),
      ).toMatchObject({ choice, played: "played" });
    }
    const log = await director.corrections({ sessionId: day.session });
    expect(log.corrections).toMatchObject([
      { matchId: semiOne!.id, correctedBy: "Dana Okafor" },
    ]);
    // The reason is in the staff log, never in a public answer.
    expect(JSON.stringify(snapshot)).not.toContain(log.corrections[0]!.reason);
  });
});

describe("the demo day: a members-only division and a prize division", () => {
  it("says which division is for members, by membership name, with no price", async () => {
    const access = await api().public.live.entryAccess({ slug: day.slug });
    expect(access.event.access).toBe("everyone");
    expect(
      access.divisions
        .filter((division) => division.access === "members_only")
        .map((division) => [division.name, division.memberships]),
    ).toEqual([["Men's Open", ["Club membership", "Founders"]]]);
    expect(JSON.stringify(access)).not.toMatch(/minor|price|\$/i);
    expect(
      await api(player).player.live.entryAccess({
        sessionId: day.session,
        divisionId: day.men,
      }),
    ).toMatchObject({
      allowed: false,
      memberships: ["Club membership", "Founders"],
      joinPath: `/clubs/${demoOrganization.slug}`,
    });
    expect(
      await api(player).player.live.entryAccess({
        sessionId: day.session,
        divisionId: day.coed,
      }),
    ).toEqual({ access: "everyone", allowed: true, teamRule: "every_player" });
    const staffView = await api(staff("front-desk")).operator.live.entryAccess({
      sessionId: day.session,
    });
    expect(staffView.memberships).toHaveLength(2);
  });

  it("shows the prize table and the total prize pool, and keeps the fee totals to payments:read", async () => {
    const prizes = await api().public.live.prizes({ slug: day.slug });
    expect(prizes).toEqual({
      divisions: [
        {
          divisionId: day.men,
          name: "Men's Open",
          mode: "percent_of_fees",
          currency: "USD",
          // 60% of 4 entries at $120.00.
          poolMinor: 28_800,
          poolShareBps: 6_000,
          basis: "fixed",
          entries: 4,
          fixedAt: expect.any(String),
          table: [
            { from: 1, to: 1, amountMinor: 14_400, shareBps: 5_000 },
            { from: 2, to: 2, amountMinor: 8_640, shareBps: 3_000 },
            { from: 3, to: 4, amountMinor: 2_880, shareBps: 2_000 },
          ],
        },
      ],
      total: { poolMinor: 28_800, currency: "USD", projected: false },
    });
    expect(JSON.stringify(prizes)).not.toContain("collectedMinor");
    for (const role of [
      "owner",
      "director",
      "manager",
      "accountant",
    ] as const) {
      const view = await api(staff(role)).operator.live.prizes({
        sessionId: day.session,
      });
      expect(
        view.divisions.find((division) => division.divisionId === day.men)!
          .fees,
        role,
      ).toEqual({
        entries: 4,
        collectedMinor: 48_000,
        refundedMinor: 0,
        basisMinor: 48_000,
      });
    }
    for (const role of ["coach", "front-desk", "scorekeeper"] as const) {
      const view = await api(staff(role)).operator.live.prizes({
        sessionId: day.session,
      });
      expect(JSON.stringify(view), role).not.toMatch(
        /collectedMinor|basisMinor|awards/,
      );
      expect(
        view.divisions.find((division) => division.divisionId === day.men),
        role,
      ).toMatchObject({ poolMinor: 28_800 });
      // Prize money cannot be set on the junior division.
      expect(
        view.divisions.find((division) => division.divisionId === day.juniors),
        role,
      ).toMatchObject({ allowed: false, mode: "none" });
    }
    await expect(
      api(staff("director")).operator.live.setDivisionPrizes({
        divisionId: day.juniors,
        prize: {
          mode: "fixed",
          places: [{ from: 1, to: 1, amountMinor: 10_000 }],
        },
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      api(staff("coach")).operator.live.setDivisionPrizes({
        divisionId: day.coed,
        prize: { mode: "none" },
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("lists what would block finishing the day", async () => {
    const preview = await api(
      staff("director"),
    ).operator.live.finishEventPreview({ sessionId: day.session });
    expect(preview).toMatchObject({ phase: "live", canFinish: false });
    expect(preview.inPlay.length).toBeGreaterThanOrEqual(3);
    expect(preview.undecided.length).toBeGreaterThan(0);
    await expect(
      api(staff("director")).operator.live.finishEvent({
        sessionId: day.session,
        previewHash: preview.previewHash,
        leaveUndecided: true,
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expect(
      await api().public.live.finalResults({ slug: day.slug }),
    ).toMatchObject({ phase: "live", divisions: [] });
  });
});

describe("the second demo event: finished and confirmed", () => {
  it("is over: no scoring, final placings stored, prize awards recorded", async () => {
    const snapshot = await snapshotOf(classic.slug);
    expect(snapshot.event).toMatchObject({
      title: "Golden Hour Classic",
      status: "completed",
      phase: "confirmed",
    });
    expect(
      snapshot.divisions[0]!.matches.every(
        (match) => match.state === "decided",
      ),
    ).toBe(true);
    const results = await api().public.live.finalResults({
      slug: classic.slug,
    });
    if (!results.changed) throw new Error("expected results");
    expect(results).toMatchObject({ phase: "confirmed", resultsVersion: 1 });
    expect(
      results.divisions[0]!.placings.map((placing) => [
        placing.place,
        placing.tied,
      ]),
    ).toEqual([
      [1, false],
      [2, false],
      [3, true],
      [3, true],
    ]);
    expect(
      await api().public.live.finalResults({
        slug: classic.slug,
        version: results.version,
      }),
    ).toEqual({ changed: false, version: results.version });
    // Scoring is closed.
    const final = snapshot.divisions[0]!.matches.at(-1)!;
    const sheet = await api(player).player.live.scoring.state({
      matchId: final.id,
    });
    if (!sheet.changed) throw new Error("expected the sheet");
    expect(sheet.claim).toMatchObject({
      allowed: false,
      refusal: "event_finished",
    });
    await expect(
      api(player).player.live.scoring.claim({
        matchId: final.id,
        deviceId: "phone-1",
        surface: "player",
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: "This event is finished, so scoring is closed.",
    });
    // The prize pool is public; the awards are the club's money.
    expect(
      await api().public.live.prizes({ slug: classic.slug }),
    ).toMatchObject({
      divisions: [{ mode: "fixed", poolMinor: 95_000 }],
      total: { poolMinor: 95_000, currency: "USD", projected: false },
    });
    const view = await api(staff("director")).operator.live.prizes({
      sessionId: classic.session,
    });
    expect(view.resultsConfirmed).toBe(true);
    expect(
      view.awards!.map((award) => [
        award.place,
        award.amountMinor,
        award.status,
      ]),
    ).toEqual([
      [1, 50_000, "marked_paid"],
      [2, 25_000, "owed"],
      [3, 10_000, "owed"],
      [3, 10_000, "owed"],
    ]);
    expect(view.awards![0]!.markedPaid).toMatchObject({
      how: "Cash at the event",
    });
    expect(view.awards![0]!.split.map((share) => share.amountMinor)).toEqual([
      25_000, 25_000,
    ]);
    expect(view.payout.available).toBe(false);
    expect(
      await api(staff("coach")).operator.live.prizes({
        sessionId: classic.session,
      }),
    ).not.toHaveProperty("awards");
    // Finishing and confirming again change nothing.
    const preview = await api(
      staff("director"),
    ).operator.live.finishEventPreview({ sessionId: classic.session });
    expect(preview).toMatchObject({
      phase: "confirmed",
      inPlay: [],
      undecided: [],
      canFinish: false,
    });
    expect(
      await api(staff("owner")).operator.live.reopenResults({
        sessionId: classic.session,
        reason: "Looking at what reopening would do",
        resumePlay: false,
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).toEqual({ phase: "finished", version: 1 });
    await expect(
      api(staff("director")).operator.live.reopenResults({
        sessionId: classic.session,
        reason: "Looking at what reopening would do",
        resumePlay: false,
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
