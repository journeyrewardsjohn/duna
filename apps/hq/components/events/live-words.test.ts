import type { PersonRole } from "@duna/core";
import { demoOrganization } from "@duna/core/demo";
import {
  createApiContext,
  createCaller,
  scopesForRoles,
  type ApiActor,
} from "@duna/api";
import { describe, expect, it } from "vitest";
import type { DeskMatch } from "./desk-model";
import { liveDemoClassic, liveDemoDay } from "./live-demo-map";
import {
  awardView,
  CLUB_PAYS_WORDS,
  correctedWords,
  correctionLogWords,
  correctionNotifies,
  correctionWords,
  finishSections,
  lockConfirm,
  overrideConfirm,
  placeRangeWords,
  placeWords,
  placingNotice,
  prizeTableView,
  prizeTotalWords,
  refusalWords,
  removeConfirm,
  SCORE_ACCESS,
  scorekeeperView,
  splitProblem,
  takeOverConfirm,
  type PrizeDivision,
} from "./live-words";

const now = new Date("2026-12-01T18:00:00.000Z");
const zone = "America/Los_Angeles";

function actor(role: PersonRole) {
  const roles: PersonRole[] = [role];
  return {
    personId: "10000000-0000-4000-8000-000000000010",
    displayName: "Test person",
    roles,
    organizationId: demoOrganization.id,
    scopes: [...scopesForRoles(roles)],
    ageBand: "adult",
    isDemo: true,
  } satisfies ApiActor;
}
const api = (role: PersonRole) =>
  createCaller(
    createApiContext({ actor: actor(role), now, useDemoActor: true }),
  );
const day = { sessionId: liveDemoDay.sessionId };
const classic = { sessionId: liveDemoClassic.sessionId };
const key = () => crypto.randomUUID();
const codeOf = async (run: () => Promise<unknown>) => {
  try {
    await run();
    return "OK";
  } catch (error) {
    return (error as { code?: string }).code ?? "UNKNOWN";
  }
};

const match = (extra: Partial<DeskMatch> = {}): DeskMatch => ({
  id: "30000000-0000-4000-8000-000000000001",
  divisionId: "30000000-0000-4000-8000-000000000002",
  divisionName: "Women's Open",
  label: "Quarter-final 2",
  bracket: "winners",
  round: 1,
  position: 2,
  state: "live",
  sideA: {
    team: { id: "30000000-0000-4000-8000-00000000000a", name: "Fox / Bauer" },
  },
  sideB: {
    team: { id: "30000000-0000-4000-8000-00000000000b", name: "Otto / Reyes" },
  },
  score: {
    sets: [
      [21, 19],
      [12, 14],
    ],
  },
  ...extra,
});

describe("who is keeping score", () => {
  it("names the scorekeeper, the capacity, the surface and when they were last heard", () => {
    const view = scorekeeperView(
      {
        displayName: "Dana Okafor",
        capacity: "staff",
        surface: "pro",
        lastSeenAt: "2026-12-01T17:59:00.000Z",
      },
      zone,
      now.getTime(),
    );
    expect(view.line).toBe("Dana Okafor is keeping score");
    expect(view.detail).toBe("Club staff, from Duna Pro. Last heard 9:59 AM.");
    expect(view.short).toBe("Score: Dana Okafor (club staff)");
    expect(view.quiet).toBe(false);
  });

  it("shows the capacity alone for a person hidden from event search", () => {
    const view = scorekeeperView({ capacity: "entrant" }, zone);
    expect(view.line).toBe("A player in the match is keeping score");
    expect(view.short).toBe("Score: a player in the match");
    expect(view.who).toBe("the scorekeeper");
    expect(`${view.line} ${view.detail}`).not.toMatch(/undefined/);
  });

  it("says when a scorekeeper has gone quiet", () => {
    const view = scorekeeperView(
      {
        displayName: "Greta L.",
        capacity: "member",
        surface: "player",
        lastSeenAt: "2026-12-01T17:50:00.000Z",
      },
      zone,
      now.getTime(),
    );
    expect(view.quiet).toBe(true);
    expect(view.detail).toContain("quiet for more than 3 minutes");
  });

  it("gives each scorekeeping rule one plain sentence", () => {
    expect(SCORE_ACCESS.map((option) => option.value)).toEqual([
      "staff_only",
      "entrants_and_officials",
      "anyone_signed_in",
    ]);
    for (const option of SCORE_ACCESS)
      expect(option.sentence.split(". ").length).toBeLessThanOrEqual(2);
  });
});

describe("each scoring action says what the other person will see", () => {
  const kept = match({
    scorekeeper: { displayName: "Greta Lang", capacity: "entrant" },
  });

  it("take over: the displaced scorekeeper's score sheet, in the server's words", () => {
    const words = takeOverConfirm(kept, zone);
    expect(words.affected).toContain("Greta Lang stops being the scorekeeper");
    expect(words.affected).toContain(
      "The club took over scoring of this match. Entries not sent from this device can only be put aside.",
    );
    expect(words.affected).toContain("neither is sent a message");
    expect(takeOverConfirm(match(), zone).affected).toContain(
      "nobody is replaced",
    );
  });

  it("remove, lock and override name who is told and what stays", () => {
    expect(removeConfirm(kept, zone).affected).toContain(
      "The club removed you as scorekeeper of this match.",
    );
    expect(lockConfirm(kept, true, zone).affected).toContain(
      "Greta Lang is removed as scorekeeper",
    );
    expect(
      lockConfirm(
        match({ scorekeeper: { displayName: "Dana", capacity: "staff" } }),
        true,
        zone,
      ).affected,
    ).toContain("Nobody is removed.");
    const override = overrideConfirm(kept, [15, 14], zone);
    expect(override.title).toBe("Set the set in play to 15–14?");
    expect(override.affected).toContain("Greta Lang keeps their turn");
  });

  it("marks a corrected match, and one corrected after play", () => {
    expect(
      correctedWords({ at: "2026-12-01T17:00:00.000Z", afterPlay: false }, zone)
        .label,
    ).toBe("Corrected");
    const after = correctedWords(
      { at: "2026-12-01T17:00:00.000Z", afterPlay: true },
      zone,
    );
    expect(after.label).toBe("Corrected after play");
    expect(after.title).toContain("Its result was kept");
  });
});

describe("refusals in plain words", () => {
  it("says who can do it when the role may not", () => {
    expect(refusalWords("scoring", "FORBIDDEN", "Missing scope")).toBe(
      "Your role can't take over, lock or override scoring. The club's owner, a director or a manager can. Nothing was changed.",
    );
    expect(refusalWords("reopen", "FORBIDDEN")).toContain(
      "Only the club's owner can reopen confirmed results.",
    );
  });

  it("keeps the server's documented sentence, role refusal or not", () => {
    expect(
      refusalWords(
        "prizes",
        "FORBIDDEN",
        "Prize money is for adult divisions only: this division has an age cap or is a junior division.",
      ),
    ).toBe(
      "Prize money is for adult divisions only: this division has an age cap or is a junior division. Nothing was changed.",
    );
    expect(
      refusalWords(
        "correction",
        "CONFLICT",
        "The division changed since you reviewed this correction. Review it again.",
      ),
    ).toContain("changed since you reviewed");
  });

  it("never shows a validator's answer or a fault as it came", () => {
    expect(refusalWords("prizes", "BAD_REQUEST", '[{"path":["prize"]}]')).toBe(
      "Something in this isn't valid. Check it and try again. Nothing was changed.",
    );
    expect(refusalWords("finish", undefined, "ECONNRESET")).toBe(
      "Something went wrong on our side. Try again. Nothing was changed.",
    );
  });
});

describe("correcting a result (the demo day)", () => {
  it("lists a later match already played and asks replay or let it stand", async () => {
    const owner = api("owner");
    const { corrections } = await owner.operator.live.corrections(day);
    const semi = corrections[0]!;
    expect(semi.match?.label).toBe("Semi-final 1");
    // The other team wins: the final was played with the wrong team.
    const flipped = semi.after.sets.map(([a, b]) => [b, a] as [number, number]);
    const preview = await owner.operator.live.correctMatchResultPreview({
      matchId: semi.matchId,
      result: { kind: "score", sets: flipped },
      choices: [],
    });
    const words = correctionWords(preview, zone);
    expect(words.headline).toMatch(/now win Semi-final 1\.$/);
    expect(preview.canApply).toBe(false);
    expect(words.choices).toHaveLength(preview.needsChoice.length);
    expect(words.choices[0]?.title).toMatch(/already played$/);
    expect(words.choices[0]?.replay).toContain("play it again as");
    expect(words.choices[0]?.stand).toContain("result corrected after play");

    const chosen = await owner.operator.live.correctMatchResultPreview({
      matchId: semi.matchId,
      result: { kind: "score", sets: flipped },
      choices: preview.needsChoice.map((entry) => ({
        matchId: entry.match.id,
        choice: "stand" as const,
      })),
    });
    expect(chosen.canApply).toBe(true);
    const after = correctionWords(chosen, zone);
    expect(after.choices).toEqual([]);
    expect(after.downstream.join(" ")).toContain("your choice: let it stand");

    const told = correctionNotifies(
      chosen,
      { words: "18–21, 19–21" },
      "Entered the wrong way round",
    );
    expect(told[0]).toContain("Reason: Entered the wrong way round");
    expect(told.join(" ")).toContain("never the reason");
  });

  it("writes the log's line: what changed, who, and what it did", async () => {
    const { corrections } = await api("owner").operator.live.corrections(day);
    const words = correctionLogWords(corrections[0]!, zone);
    expect(words.title).toContain("Men's Open · Semi-final 1");
    expect(words.change).toMatch(/corrected to 21–18, 21–19$/);
    expect(words.meta).toContain("Dana Okafor");
    expect(words.effects[0]).toBe("2 teams told");
  });
});

describe("finishing and confirming", () => {
  it("says what blocks finishing and what is left unplayed", async () => {
    const preview = await api("owner").operator.live.finishEventPreview(day);
    const sections = finishSections(preview);
    expect(preview.canFinish).toBe(false);
    expect(sections[0]?.id).toBe("inPlay");
    expect(sections[0]?.blocks).toBe("finish");
    expect(
      sections.find((section) => section.id === "undecided")?.effect,
    ).toContain("no final place");
  });

  it("words a placing as the entrant reads it", async () => {
    const preview =
      await api("owner").operator.live.confirmResultsPreview(classic);
    const [division] = preview.divisions;
    expect(
      division?.placings.map((entry) => placeWords(entry.place, entry.tied)),
    ).toEqual(["1st", "2nd", "3rd (shared)", "3rd (shared)"]);
    expect(placingNotice(3, true, "Men's Open")).toBe(
      "Results are confirmed. You finished 3rd (shared) in Men's Open.",
    );
    expect(placeRangeWords(3, 4)).toBe("3rd–4th");
    expect(placeRangeWords(11, 13)).toBe("11th–13th");
  });
});

describe("prize money: every number is the server's", () => {
  it("draws a division's table and says projected exactly as given", () => {
    const division: PrizeDivision = {
      divisionId: "30000000-0000-4000-8000-000000000002",
      name: "Men's Open",
      mode: "percent_of_fees",
      currency: "USD",
      poolMinor: 72_000,
      poolShareBps: 6_000,
      basis: "projected",
      entries: 10,
      table: [
        { from: 1, to: 1, amountMinor: 36_000, shareBps: 5_000 },
        { from: 2, to: 2, amountMinor: 21_600, shareBps: 3_000 },
        { from: 3, to: 4, amountMinor: 7_200, shareBps: 2_000 },
      ],
      allowed: true,
    };
    const view = prizeTableView(division);
    expect(view.basis).toBe("Projected at 10 entries");
    expect(view.share).toBe("60% of entry fees");
    expect(view.pool).toBe("$720.00");
    expect(
      view.rows.map((row) => `${row.place} ${row.share} ${row.amount}`),
    ).toEqual(["1st 50% $360.00", "2nd 30% $216.00", "3rd–4th 20% $72.00"]);
    expect(
      prizeTableView({ ...division, basis: "fixed", entries: 1 }).basis,
    ).toBe("Fixed at 1 entry");
    expect(
      prizeTotalWords({ poolMinor: 72_000, currency: "USD", projected: true }),
    ).toBe("$720.00");
    expect(prizeTotalWords(undefined)).toBeUndefined();
  });

  it("shows an award with its split and how it was paid", async () => {
    const prizes = await api("owner").operator.live.prizes(classic);
    const [paid, owed] = prizes.awards!;
    const view = awardView(paid!, zone);
    expect(view.status.label).toBe("Marked paid");
    expect(view.paid).toContain('"Cash at the event"');
    expect(view.split).toHaveLength(2);
    expect(awardView(owed!, zone).canEdit).toBe(true);
    expect(splitProblem(owed!, [owed!.amountMinor, 0])).toBeUndefined();
    expect(splitProblem(owed!, [100, 100])).toContain("must add up to");
    expect(splitProblem(owed!, [null, 100])).toBe(
      "Enter an amount for every player.",
    );
    expect(CLUB_PAYS_WORDS).toContain("The club pays winners itself");
  });
});

describe("what each role is given by the server", () => {
  const withoutMoney: PersonRole[] = ["coach", "front-desk", "scorekeeper"];

  it("coach, front desk and scorer get the prize table but no fee totals and no awards", async () => {
    for (const role of withoutMoney) {
      const live = await api(role).operator.live.prizes(day);
      const confirmed = await api(role).operator.live.prizes(classic);
      expect(live.divisions.some((division) => division.mode !== "none")).toBe(
        true,
      );
      for (const answer of [live, confirmed]) {
        expect("awards" in answer, role).toBe(false);
        for (const division of answer.divisions)
          expect("fees" in division, role).toBe(false);
      }
      expect(confirmed.total?.poolMinor).toBeGreaterThan(0);
    }
    const owner = await api("owner").operator.live.prizes(day);
    expect(owner.divisions.some((division) => division.fees)).toBe(true);
  });

  it("a coach, the front desk and a scorer cannot take over, correct, finish or set prizes", async () => {
    const desk = await api("owner").operator.live.eventDesk(day);
    const live = desk.courts.find((court) => court.now?.scorekeeper)!.now!;
    const { corrections } = await api("owner").operator.live.corrections(day);
    for (const role of withoutMoney) {
      const caller = api(role);
      expect(
        await codeOf(() =>
          caller.operator.live.takeOverScoring({
            matchId: live.id,
            deviceId: "hq-test-device",
            surface: "hq",
            confirmed: true,
            idempotencyKey: key(),
          }),
        ),
        role,
      ).toBe("FORBIDDEN");
      expect(
        await codeOf(() =>
          caller.operator.live.correctMatchResultPreview({
            matchId: corrections[0]!.matchId,
            result: { kind: "score", sets: [[21, 10]] },
            choices: [],
          }),
        ),
        role,
      ).toBe("FORBIDDEN");
      expect(
        await codeOf(() =>
          caller.operator.live.finishEvent({
            ...day,
            previewHash: "not-reviewed",
            leaveUndecided: true,
            confirmed: true,
            idempotencyKey: key(),
          }),
        ),
        role,
      ).toBe("FORBIDDEN");
      expect(
        await codeOf(() =>
          caller.operator.live.setDivisionPrizes({
            divisionId: desk.courts[0]!.now?.divisionId ?? live.divisionId,
            prize: { mode: "none" },
            confirmed: true,
            idempotencyKey: key(),
          }),
        ),
        role,
      ).toBe("FORBIDDEN");
    }
  });

  it("a scorer is not shown the corrections log; a coach reads it", async () => {
    expect(
      await codeOf(() => api("scorekeeper").operator.live.corrections(day)),
    ).toBe("FORBIDDEN");
    expect(
      (await api("coach").operator.live.corrections(day)).corrections.length,
    ).toBeGreaterThan(0);
  });

  it("only the owner reopens confirmed results; a manager cannot set prizes", async () => {
    const reopen = (role: PersonRole) =>
      codeOf(() =>
        api(role).operator.live.reopenResults({
          ...classic,
          reason: "A score sheet turned up",
          resumePlay: false,
          confirmed: true,
          idempotencyKey: key(),
        }),
      );
    expect(await reopen("manager")).toBe("FORBIDDEN");
    expect(await reopen("owner")).toBe("OK");
    const prizes = await api("manager").operator.live.prizes(classic);
    expect(prizes.awards).toBeDefined();
    expect(
      await codeOf(() =>
        api("manager").operator.live.markPrizeAward({
          awardId: prizes.awards![1]!.id,
          paid: true,
          how: "Cash",
          confirmed: true,
          idempotencyKey: key(),
        }),
      ),
    ).toBe("FORBIDDEN");
  });

  it("who may keep score reads for staff, with its default", async () => {
    expect(
      (await api("coach").operator.live.scoreAccess(day)).scoreAccess,
    ).toBe("anyone_signed_in");
  });
});
