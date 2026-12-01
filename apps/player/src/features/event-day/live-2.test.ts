/**
 * M-LIVE-2 in the Player: the words for every new state, the routes and
 * their parents, and where a notice opens. The queue of unsent points and
 * the refusal words are tested with the shared score sheet
 * (`packages/ui/src/native/event-day/scorekeeper.test.tsx`); here the same
 * sheet runs on the real scoring engine.
 */
import { describe, expect, it } from "vitest";
import { standardBeachFormat } from "@duna/league-engine/scoring";
import {
  acknowledgeBatch,
  enqueueEntry,
  nextScoreBatch,
  pointOutcome,
  queueFromLog,
  sheetScore,
  shownEvents,
} from "@duna/tideline-core/scorekeeper";
import { seedScoringLog } from "@duna/tideline-core/scorekeeper-memory";
import {
  deepLinkNavigation,
  internalPathTarget,
  parsePlayerDeepLink,
} from "../../app/deep-links";
import { coldParentProblems, coldPath } from "../../app/route-parents";
import { ROUTES } from "../../app/router";
import { initialShellState, shellReducer } from "../../app/shell-state";
import { dayRows } from "./day-model";
import {
  activityLine,
  confirmStanding,
  correctedMark,
  keeperLine,
  membersOnlyDivisions,
  membersOnlyView,
  myEntryRefusal,
  myPlacings,
  phaseWords,
  pointTrail,
  prizesView,
  stillNeedMembership,
  WAITING_TO_CONFIRM,
} from "./live-2-model";
import { eventMatchView, findEventMatch } from "./match-model";
import {
  isLiveNoticeLink,
  liveNoticeLink,
  matchNotice,
  rememberMatchNotice,
} from "./notice-link";
import {
  previewEntryRules,
  previewFinalResults,
  previewLiveDay,
  previewMatchPoints,
  previewPrizes,
} from "./preview-event-day";
import { previewScoring, scoreEngine } from "./scoring";

const NOW = Date.UTC(2026, 11, 1, 18, 0);
const UTC = "UTC";

describe("the score sheet on the real scoring engine", () => {
  const start = {
    id: "00000000-0000-4000-8000-000000000000",
    type: "match-started" as const,
    initialServer: "A" as const,
    occurredAt: new Date(0).toISOString(),
  };

  it("knows the point that takes a set and the one that ends the match", () => {
    const at = (sets: [number, number][]) =>
      seedScoringLog(scoreEngine, start, sets);
    expect(
      pointOutcome(scoreEngine, at([[14, 11]]), standardBeachFormat, "A"),
    ).toBe("point");
    expect(
      pointOutcome(scoreEngine, at([[20, 18]]), standardBeachFormat, "A"),
    ).toBe("set");
    expect(
      pointOutcome(
        scoreEngine,
        at([
          [21, 18],
          [20, 18],
        ]),
        standardBeachFormat,
        "A",
      ),
    ).toBe("match");
  });

  it("shows unsent points at once and sends them in order to the server", async () => {
    const { snapshot } = previewLiveDay("bracket", NOW);
    const match = findEventMatch(snapshot, "pv-s1")!;
    const { api } = previewScoring("keeping", match, "member");
    const state = await api.state({ matchId: match.id, deviceId: "device-1" });
    if (!state.changed) throw new Error("expected the sheet");
    let queue = queueFromLog(match.id, state.events, state);
    for (const [index, side] of (["A", "A", "B"] as const).entries())
      queue = enqueueEntry(
        queue,
        scoreEngine.point(
          side,
          `10000000-0000-4000-8000-00000000000${index}`,
          new Date(NOW).toISOString(),
        ),
      );
    // 14-11 in the second set, plus two for A and one for B, before any send.
    expect(
      sheetScore(scoreEngine.fold(shownEvents(queue), state.format)).points,
    ).toEqual([16, 12]);
    const batch = nextScoreBatch(
      queue,
      () => "20000000-0000-4000-8000-000000000001",
    )!;
    const answer = await api.recordPoint({
      matchId: match.id,
      deviceId: "device-1",
      surface: "player",
      entries: batch.entries,
      idempotencyKey: batch.key,
    });
    queue = acknowledgeBatch(
      batch.queue,
      batch.entries.map((entry) => entry.event.id),
      answer,
    );
    expect(answer.accepted).toBe(3);
    expect(queue.pending).toHaveLength(0);
    expect(sheetScore(answer.score).points).toEqual([16, 12]);
  });

  it("a member's final score waits; the officiating team's stands", async () => {
    const { snapshot } = previewLiveDay("bracket", NOW);
    const match = findEventMatch(snapshot, "pv-s1")!;
    const member = await previewScoring(
      "final",
      match,
      "member",
    ).api.endMatchPreview({
      matchId: match.id,
      how: { kind: "point", winner: "A" },
    });
    expect(member.endsMatch).toBe(true);
    expect(member.standsAtOnce).toBe(false);
    const official = await previewScoring(
      "final",
      match,
      "officiating_team",
    ).api.endMatchPreview({
      matchId: match.id,
      how: { kind: "point", winner: "A" },
    });
    expect(official.standsAtOnce).toBe(true);
  });
});

describe("watching a match", () => {
  const { snapshot, day } = previewLiveDay("normal", NOW);
  const live = findEventMatch(snapshot, "pv-b4")!;
  const hidden = findEventMatch(snapshot, "pv-a2")!;
  const corrected = findEventMatch(snapshot, "pv-b3")!;

  it("says who keeps score exactly as returned", () => {
    expect(keeperLine(live)).toBe("Dana Cole is keeping score (club staff)");
    // Hidden from event search: the capacity alone, never a name.
    expect(keeperLine(hidden)).toBe("A player in the match is keeping score");
    expect(keeperLine(corrected)).toBeNull();
  });

  it("says the latest change without a name", () => {
    expect(activityLine(live, UTC)).toMatch(/^The club took over scoring · /);
    expect(activityLine(hidden, UTC)).toMatch(
      /^A scorekeeper started \(a player in the match\) · /,
    );
  });

  it("shows points as they were called", () => {
    const points = previewMatchPoints(live);
    expect(points).toHaveLength(25);
    const trail = pointTrail(points, {
      a: "Haas / Brandt",
      b: "Ortega / Lim",
    })!;
    expect(trail.marks).toHaveLength(12);
    expect(trail.sentence).toMatch(/^Last 12 points: Haas \/ Brandt \d+, /);
    expect(pointTrail([], { a: "A", b: "B" })).toBeNull();
  });

  it("marks a corrected result with its time, on the match and the day's row", () => {
    const mark = correctedMark(corrected, UTC)!;
    expect(mark.chip).toMatch(/^Corrected \d{1,2}:\d{2} [AP]M$/);
    expect(mark.line).toBeUndefined();
    expect(
      correctedMark(
        {
          ...corrected,
          corrected: { at: corrected.corrected!.at, afterPlay: true },
        },
        UTC,
      )?.line,
    ).toBe("Result corrected after play");
    const row = dayRows({
      ...day,
      event: { ...day.event, timezone: UTC },
    }).find((entry) => entry.id === "pv-b3")!;
    expect(row.corrected).toBe(mark.chip);
    expect(row.detail).toContain(mark.chip);
    expect(correctedMark(live, UTC)).toBeNull();
  });

  it("a reported score waits on the team that has not confirmed it", () => {
    const facts = {
      teamA: { people: [{ id: "me" }, { id: "partner" }] },
      teamB: { people: [{ id: "them" }] },
      confirmation: { confirmedPersonIds: ["them"] },
    };
    expect(confirmStanding(facts, "me")).toBe("you");
    expect(confirmStanding(facts, "them")).toBe("them");
    expect(confirmStanding(facts, "a-fan")).toBe("them");
    expect(confirmStanding(undefined, "me")).toBeNull();
    expect(WAITING_TO_CONFIRM).toBe(
      "Waiting for the other team or the desk to confirm",
    );
    const pending = previewLiveDay("pending", NOW).snapshot;
    expect(
      eventMatchView(findEventMatch(pending, "pv-b5")!, UTC).status.text,
    ).toBe("Score to confirm");
  });
});

describe("members only", () => {
  const rules = previewEntryRules();
  const division = rules.divisions[0]!.divisionId;

  it("names the memberships that qualify and where to join, never a price", () => {
    const view = membersOnlyView(rules, division)!;
    expect(view.title).toBe("Members only");
    expect(view.memberships).toBe(
      "A Club membership or Founders membership qualifies.",
    );
    expect(view.rule).toBe("Every player on a team needs a membership.");
    expect(view.joinPath).toBe("/clubs/golden-hour");
    expect(JSON.stringify(view)).not.toMatch(/\$|price|amount/i);
    expect(membersOnlyDivisions(rules)).toEqual(["Open"]);
  });

  it("shows nothing when entry is open to everyone", () => {
    expect(membersOnlyView(rules, "another-division")).toBeNull();
    expect(membersOnlyView(undefined, division)).toBeNull();
  });

  it("says who still needs a membership, from the server's answers", () => {
    const no = {
      access: "members_only",
      allowed: false,
      teamRule: "every_player",
    } as const;
    const yes = { ...no, allowed: true };
    expect(stillNeedMembership([{ name: "You", answer: yes }])).toBeNull();
    expect(stillNeedMembership([{ name: "You", answer: no }])).toBe(
      "You still need a membership.",
    );
    expect(
      stillNeedMembership([
        { name: "Mara", answer: yes },
        { name: "Juno", answer: no },
      ]),
    ).toBe("Juno still needs a membership.");
    expect(
      stillNeedMembership([
        { name: "Juno", answer: no },
        { name: "Sam", answer: no },
      ]),
    ).toBe("Juno and Sam still need a membership.");
    // No answer for a person is not a refusal.
    expect(
      stillNeedMembership([{ name: "Kai", answer: undefined }]),
    ).toBeNull();
  });

  it("uses the server's own refusal words", () => {
    expect(
      myEntryRefusal({
        ...{ access: "members_only", teamRule: "every_player" },
        allowed: true,
      }),
    ).toBeNull();
    expect(
      myEntryRefusal({
        access: "members_only",
        allowed: false,
        teamRule: "every_player",
        message: "This division is for members of Golden Hour Beach Club.",
        joinPath: "/clubs/golden-hour",
      }),
    ).toEqual({
      text: "This division is for members of Golden Hour Beach Club.",
      joinPath: "/clubs/golden-hour",
    });
  });
});

describe("finished and confirmed", () => {
  const { day } = previewLiveDay("confirmed", NOW);

  it("ends the day with the person's placing and its prize", () => {
    const placings = myPlacings(
      previewFinalResults("confirmed"),
      day,
      previewPrizes("confirmed"),
      true,
    );
    expect(placings).toHaveLength(1);
    expect(placings[0]!.sentence).toBe("You finished 3rd (shared) in Open");
    expect(placings[0]!.prize).toBe("$100.00");
    expect(
      myPlacings(previewFinalResults("confirmed"), day, undefined, false)[0],
    ).toMatchObject({ sentence: "Mara Lewis finished 3rd (shared) in Open" });
  });

  it("shows no placing and no prize beside one before confirmation", () => {
    expect(
      myPlacings(
        previewFinalResults("finished"),
        day,
        previewPrizes("finished"),
        true,
      ),
    ).toEqual([]);
    expect(phaseWords("finished")).toBe("Finished");
    expect(phaseWords("confirmed")).toBe("Results confirmed");
    expect(phaseWords("live")).toBeNull();
  });

  it("shows the prize table and the total as returned", () => {
    const fixed = prizesView(previewPrizes("confirmed"))!;
    expect(fixed.total).toEqual({ amount: "$950.00", projected: false });
    expect(fixed.tables[0]!.rows).toEqual([
      { place: "1st", amount: "$500.00" },
      { place: "2nd", amount: "$250.00" },
      { place: "3rd to 4th", amount: "$100.00" },
    ]);
    expect(fixed.tables[0]!.basis).toBeUndefined();
    const projected = prizesView(previewPrizes("normal"))!;
    expect(projected.total?.projected).toBe(true);
    expect(projected.tables[0]!.basis).toBe("Projected at 8 entries");
    expect(projected.tables[0]!.rows[0]).toEqual({
      place: "1st",
      amount: "$288.00",
      share: "50% of the pool",
    });
  });

  it("shows nothing where the server publishes no prize (a junior division)", () => {
    expect(prizesView({ divisions: [] })).toBeNull();
    expect(prizesView(undefined)).toBeNull();
    expect(
      prizesView({
        divisions: [
          {
            divisionId: "d",
            name: "Under 16",
            mode: "none",
            currency: "USD",
            poolMinor: 0,
            table: [],
          },
        ],
      }),
    ).toBeNull();
    // A placing in a division without a prize carries none.
    expect(
      myPlacings(
        previewFinalResults("confirmed"),
        day,
        { divisions: [] },
        true,
      )[0]!.prize,
    ).toBeUndefined();
  });
});

describe("routes and their parents", () => {
  it("the score sheet sits on its match and the results on the day", () => {
    expect(coldParentProblems()).toEqual([]);
    expect(coldPath("eventScore")).toEqual(["eventDay", "eventMatch"]);
    expect(coldPath("eventResults")).toEqual(["eventDay"]);
    expect(ROUTES.eventScore.tab).toBe("play");
    expect(ROUTES.eventScore.chrome).toBe("screen");
    expect(ROUTES.eventResults.listed).toBe(false);
  });

  it("a cold link to a score sheet opens on that match of that event", () => {
    const link = parsePlayerDeepLink(
      "duna://events/golden-hour-open/matches/match-7/score",
    );
    expect(link).toEqual({
      kind: "event-match",
      slug: "golden-hour-open",
      matchId: "match-7",
      view: "score",
    });
    const navigation = deepLinkNavigation(link!)!;
    expect(navigation).toMatchObject({
      type: "open",
      route: "eventScore",
      targetId: "golden-hour-open",
      subject: "match-7",
    });
    const cold = shellReducer(
      initialShellState(),
      navigation.type === "open"
        ? { ...navigation, origin: "cold" }
        : navigation,
    );
    const sheet = cold.stacks.play!;
    expect(sheet.key).toBe("eventScore");
    expect(sheet.parent).toMatchObject({
      key: "eventMatch",
      targetId: "golden-hour-open",
      subject: "match-7",
    });
    expect(sheet.parent?.parent).toMatchObject({
      key: "eventDay",
      targetId: "golden-hour-open",
    });
    // Back from the sheet is the match; back again is the day.
    const back = shellReducer(cold, { type: "back" });
    expect(back.stacks.play?.key).toBe("eventMatch");
  });

  it("a link to the final results opens them on the event's day", () => {
    const link = parsePlayerDeepLink(
      "duna://events/golden-hour-classic/results",
    );
    expect(link).toEqual({
      kind: "event-results",
      slug: "golden-hour-classic",
    });
    expect(deepLinkNavigation(link!)).toEqual({
      type: "open",
      route: "eventResults",
      targetId: "golden-hour-classic",
    });
    expect(internalPathTarget("/events/golden-hour-classic/results")).toEqual({
      kind: "navigate",
      action: {
        type: "open",
        route: "eventResults",
        targetId: "golden-hour-classic",
      },
    });
    // The match link still opens the match.
    expect(
      parsePlayerDeepLink("duna://events/golden-hour-open/matches/match-7"),
    ).toEqual({
      kind: "event-match",
      slug: "golden-hour-open",
      matchId: "match-7",
    });
  });
});

describe("where a notice opens", () => {
  const day = "duna://events/golden-hour-open/my-day";

  it("a corrected result opens its match and keeps what changed", () => {
    const data = {
      deepLink: day,
      trigger: "result-corrected",
      matchId: "0b0e9a0e-1111-4222-8333-444455556666",
    };
    expect(liveNoticeLink(data)).toBe(
      "duna://events/golden-hour-open/matches/0b0e9a0e-1111-4222-8333-444455556666",
    );
    rememberMatchNotice(data, {
      title: "A corrected result changed your day",
      body: "Now in Semi-final 1 against Haas / Brandt (Court 3, 11:20 AM).",
    });
    expect(matchNotice(data.matchId)).toEqual({
      title: "A corrected result changed your day",
      body: "Now in Semi-final 1 against Haas / Brandt (Court 3, 11:20 AM).",
    });
    expect(matchNotice("another")).toBeNull();
  });

  it("confirmed results open the final results; the rest open the day", () => {
    expect(liveNoticeLink({ deepLink: day, trigger: "final-placing" })).toBe(
      "duna://events/golden-hour-open/results",
    );
    expect(liveNoticeLink({ deepLink: day, trigger: "court-changed" })).toBe(
      day,
    );
    // A correction without a match still opens the day.
    expect(liveNoticeLink({ deepLink: day, trigger: "result-corrected" })).toBe(
      day,
    );
    expect(
      liveNoticeLink({
        deepLink: day,
        trigger: "result-corrected",
        matchId: "../../account",
      }),
    ).toBe(day);
    expect(liveNoticeLink({ deepLink: "duna://messages/1" })).toBeNull();
    expect(liveNoticeLink(undefined)).toBeNull();
    expect(isLiveNoticeLink(day)).toBe(true);
    // Other kinds of notice keep no words.
    rememberMatchNotice(
      { deepLink: day, trigger: "court-changed", matchId: "m-2" },
      { body: "Court 5" },
    );
    expect(matchNotice("m-2")).toBeNull();
  });
});
