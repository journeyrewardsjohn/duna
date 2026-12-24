import { trainingTeamsDemo } from "@duna/core/demo/training-teams";
import { trainingDemoComing } from "@duna/core/demo/training-answers";
import { describe, expect, it } from "vitest";
import {
  actorInput,
  answerByLine,
  mayStepDown,
  needsAnswer,
  offeringPrice,
  registerPath,
  termsLine,
  firstPracticeLines,
  guardianLine,
  madeTitle,
  MATES_SHOWN,
  nameFace,
  noticeTarget,
  orderedNotices,
  publishedLine,
  revealMates,
  revealPlan,
  sessionWhen,
  signUpRows,
  type ComingSession,
  nextToAnswer,
  teamSessions,
  withAnswers,
  type OpenTryout,
  type Reveal,
  type TeamNotice,
} from "./teams-model";

const tryout = trainingTeamsDemo.openTryouts.items[0] as OpenTryout;
const reveal = trainingTeamsDemo.reveal as Extract<Reveal, { outcome: "made" }>;

describe("the reveal", () => {
  it("lands the mark, the title, the coaches, each teammate, the practice, then the button", () => {
    const plan = revealPlan(9, false);
    expect(plan.title).toBe(760);
    expect(plan.coaches).toBeGreaterThan(plan.title);
    expect(plan.mates[0]).toBeGreaterThan(plan.coaches);
    expect(plan.mates[1]! - plan.mates[0]!).toBe(120);
    expect(plan.practice).toBeGreaterThan(plan.mates.at(-1)!);
    expect(plan.action).toBeGreaterThan(plan.practice);
    // Medium as the mark completes, success as the title lands, a tick each.
    expect(plan.haptics.map((beat) => beat.kind)).toEqual([
      "medium",
      "success",
      ...Array.from({ length: 9 }, () => "tick"),
    ]);
    expect(plan.haptics[0]!.at).toBe(760);
  });

  it("shows everything at once under reduced motion, with one success", () => {
    const plan = revealPlan(9, true);
    expect([plan.title, plan.coaches, plan.practice, plan.action]).toEqual([
      0, 0, 0, 0,
    ]);
    expect(plan.mates.every((at) => at === 0)).toBe(true);
    expect(plan.haptics).toEqual([{ at: 0, kind: "success" }]);
  });

  it("names teammates one by one up to a limit", () => {
    expect(revealPlan(30, false).mates).toHaveLength(MATES_SHOWN);
  });

  it("leaves the person out of their own teammates", () => {
    const mates = revealMates(reveal);
    expect(mates).toHaveLength(reveal.team.players.length - 1);
    expect(mates.some((mate) => mate.personId === reveal.person.personId)).toBe(
      false,
    );
    // Juniors arrive as the API sends them: first name and last initial.
    expect(mates.every((mate) => !/\s\w{2,}$/.test(mate.displayName))).toBe(
      true,
    );
  });

  it("says the team in the title, in the UI face when the name has a digit", () => {
    expect(madeTitle("Tide")).toBe("You made Tide.");
    expect(nameFace("Tide")).toBe("brand");
    expect(nameFace("16U Gold")).toBe("ui");
  });

  it("says the first practice in the program's timezone", () => {
    expect(firstPracticeLines(reveal.firstPractice!)).toEqual({
      title: "First practice Mon, Dec 7",
      detail: "4:30 PM · " + reveal.firstPractice!.venueName,
    });
  });
});

describe("the sealed card", () => {
  const card = trainingTeamsDemo.myResults.items[0]!;
  it("tells a junior their guardian got it too, and a guardian whose it is", () => {
    expect(guardianLine(card, false)).toBeUndefined();
    expect(guardianLine(card, true)).toMatch(/guardian got this too/);
    expect(
      guardianLine(
        {
          actingAsGuardian: true,
          person: { ...card.person, displayName: "Ada Lewis" },
        },
        false,
      ),
    ).toMatch(/^This is Ada's result/);
  });
});

describe("notices", () => {
  const base = trainingTeamsDemo.notices.items[0] as TeamNotice;
  it("a results notice opens the result; a quiet one opens the team", () => {
    expect(noticeTarget(base, base.aboutPersonId)).toEqual({
      route: "teamResult",
      targetId: base.resultId,
    });
    const moved: TeamNotice = {
      ...base,
      kind: "moved",
      title: "You've moved to Swell",
      resultId: undefined,
      teamId: "t-swell",
    };
    expect(noticeTarget(moved, base.aboutPersonId)).toEqual({
      route: "team",
      targetId: "t-swell",
    });
    // A guardian's notice about their junior opens the junior's team.
    expect(noticeTarget(moved, "someone-else")).toEqual({
      route: "team",
      targetId: "t-swell",
      personId: base.aboutPersonId,
    });
  });

  it("lists unread first, newest first", () => {
    const old: TeamNotice = {
      ...base,
      id: "a",
      createdAt: "2026-11-01T00:00:00.000Z",
    };
    const read: TeamNotice = {
      ...base,
      id: "b",
      createdAt: "2026-12-01T00:00:00.000Z",
      readAt: "2026-12-01T01:00:00.000Z",
    };
    const fresh: TeamNotice = {
      ...base,
      id: "c",
      createdAt: "2026-11-30T00:00:00.000Z",
    };
    expect(orderedNotices([old, read, fresh]).map((n) => n.id)).toEqual([
      "c",
      "a",
      "b",
    ]);
  });
});

describe("tryout sign-up", () => {
  it("offers Sign up while open, Withdraw once signed up, nothing when closed", () => {
    expect(signUpRows(tryout)[0]).toMatchObject({
      label: "You",
      action: "sign-up",
    });
    const signed = {
      ...tryout,
      people: tryout.people.map((p) => ({ ...p, signedUp: true })),
    };
    expect(signUpRows(signed)[0]).toMatchObject({ action: "withdraw" });
    const closed = { ...tryout, signupOpen: false };
    expect(signUpRows(closed)[0]).toMatchObject({
      action: null,
      state: "Sign-up is closed",
    });
  });

  it("acts for a junior with their id, and for the caller without one", () => {
    const withJunior: OpenTryout = {
      ...tryout,
      people: [
        ...tryout.people,
        {
          personId: "junior-1",
          displayName: "Ada L.",
          self: false,
          signedUp: false,
          fits: "yes",
        },
      ],
    };
    const rows = signUpRows(withJunior);
    expect(rows[1]).toMatchObject({ label: "Ada L.", action: "sign-up" });
    expect(actorInput(rows[0]!, withJunior)).toEqual({});
    expect(actorInput(rows[1]!, withJunior)).toEqual({ personId: "junior-1" });
  });

  it("says when, in the tryout's timezone", () => {
    expect(sessionWhen(tryout)).toBe("Sun, Dec 13 · 9:00 AM to 11:00 AM");
  });
});

describe("the sealed card", () => {
  it("tells the time in the program's zone, naming it when it is not the device's", () => {
    const [card] = trainingTeamsDemo.myResults.items;
    expect(card!.timezone).toBe("America/Los_Angeles");
    expect(
      publishedLine(card!.publishedAt, card!.timezone, "America/Los_Angeles"),
    ).toBe("Published Nov 27, 6:00 PM");
    expect(
      publishedLine(card!.publishedAt, card!.timezone, "Europe/London"),
    ).toBe("Published Nov 27, 6:00 PM PST");
  });

  it("has a not-placed result in the fixture for the plain screen", () => {
    expect(
      trainingTeamsDemo.myResults.items.map((card) => card.state),
    ).toContain("not-placed");
    expect(trainingTeamsDemo.notPlacedReveal.club.slug).toBeTruthy();
  });
});

describe("a tryout with a fee, a waiver or a choice of program", () => {
  const season = trainingTeamsDemo.openTryouts.items[1] as OpenTryout;
  const as = (over: Partial<OpenTryout["people"][number]>): OpenTryout => ({
    ...season,
    people: season.people.map((person) => ({ ...person, ...over })),
  });

  it("opens the registration, and says why when it can't", () => {
    expect(signUpRows(season)[0]).toMatchObject({ action: "register" });
    expect(signUpRows(as({ fits: "unknown" }))[0]).toMatchObject({
      action: "register",
      state: "Needs a birth date",
    });
    expect(signUpRows(as({ fits: "too-old" }))[0]).toMatchObject({
      action: null,
      state: "This date is for younger players",
    });
    expect(signUpRows({ ...season, placesLeft: 0 })[0]).toMatchObject({
      action: null,
      state: "This date is full",
    });
  });

  it("lets a held place finish paying, even when the date is full", () => {
    const paying = as({
      registration: {
        status: "pending-payment",
        heldUntil: "2027-01-02T01:35:00.000Z",
      },
    });
    expect(signUpRows({ ...paying, placesLeft: 0 })[0]).toMatchObject({
      action: "finish-paying",
      state: "Place held until 5:35 PM",
    });
  });

  it("names the fee and the places, and links to the page for the person", () => {
    expect(termsLine(season)).toBe("$45.00 to register · 14 places left");
    expect(termsLine(tryout)).toBeUndefined();
    expect(registerPath(season, "p1")).toBe(
      `/app/teams/tryouts/${season.id}?program=${season.programId}&for=p1`,
    );
  });
});

describe("answering a place", () => {
  it("waits for an answer only once opened", () => {
    expect(needsAnswer({ state: "sealed" })).toBe(false);
    expect(needsAnswer({ state: "opened", answer: "pending" })).toBe(true);
    expect(needsAnswer({ state: "opened", answer: "accepted" })).toBe(false);
  });

  it("says the last moment in the program's zone, and prices joining", () => {
    expect(
      answerByLine("2027-01-09T04:00:00.000Z", "America/Los_Angeles"),
    ).toBe("Answer by Fri, Jan 8, 8:00 PM PST");
    expect(
      offeringPrice({
        title: "Dues",
        href: "/x",
        fromMinor: 25000,
        currency: "USD",
        recurringInterval: "month",
      }),
    ).toBe("From $250.00 a month");
    expect(mayStepDown("cost")).toBe(true);
    expect(mayStepDown("other-team")).toBe(false);
  });
});

describe("coming up", () => {
  const sessions = trainingDemoComing(
    new Date("2026-12-22T18:00:00.000Z"),
  ) as ComingSession[];
  const [first] = sessions;

  it("asks on Home about the next one without an answer", () => {
    expect(nextToAnswer(sessions)?.id).toBe(first!.id);
    const answered = withAnswers(sessions, {
      ...first!,
      people: [{ ...first!.people[0]!, state: "in" }],
    });
    expect(answered[0]!.people[0]!.state).toBe("in");
    // The second is already "in"; the moved match asks again.
    expect(nextToAnswer(answered)?.people[0]!.state).toBe("ask-again");
    // A cancelled practice never asks.
    expect(
      nextToAnswer(answered.filter((item) => item.cancelledReason)),
    ).toBeUndefined();
  });

  it("shows a team page its own program and its one person", () => {
    const me = first!.people[0]!;
    const family = [
      {
        ...first!,
        people: [me, { ...me, personId: "junior", self: false }],
      },
    ];
    expect(teamSessions(family, first!.programId, "junior")).toEqual([
      { ...first!, people: [{ ...me, personId: "junior", self: false }] },
    ]);
    expect(teamSessions(family, "another-program", me.personId)).toEqual([]);
  });
});
