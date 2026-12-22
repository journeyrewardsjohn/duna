import { describe, expect, it } from "vitest";
import {
  messageClubHref,
  nameHasDigits,
  type Notice,
  noticeHref,
  noticesFor,
  type OpenTryout,
  peopleFor,
  placeLine,
  publishedLine,
  replayHref,
  type ResultCard,
  resultCardLine,
  sealedCompanionLine,
  TEAM_COLOURS,
  teamColour,
  timeRange,
  tryoutState,
  tryoutStateWords,
} from "./teams-model";

const me = "00000000-0000-4000-8000-000000000001";
const remy = "00000000-0000-4000-8000-000000000002";

const tryout = (over: Partial<OpenTryout> = {}): OpenTryout => ({
  id: "00000000-0000-4000-8000-0000000000a1",
  programId: "00000000-0000-4000-8000-0000000000b1",
  programTitle: "Sunset Juniors 16U",
  organizationName: "Sunset Beach Club",
  title: "Second look",
  startsAt: "2026-12-13T17:00:00.000Z",
  endsAt: "2026-12-13T19:00:00.000Z",
  timezone: "America/Los_Angeles",
  signupOpen: true,
  organizationId: "00000000-0000-4000-8000-0000000000d1",
  feeMinor: 0,
  currency: "USD",
  programs: [],
  needsRegistration: false,
  people: [
    {
      personId: remy,
      displayName: "Remy Lewis",
      self: false,
      signedUp: true,
      fits: "yes",
    },
    {
      personId: me,
      displayName: "Mara Lewis",
      self: true,
      signedUp: false,
      fits: "yes",
    },
  ],
  ...over,
});

const card = (over: Partial<ResultCard> = {}): ResultCard => ({
  resultId: "00000000-0000-4000-8000-0000000000c1",
  programId: "00000000-0000-4000-8000-0000000000b1",
  programTitle: "Sunset Juniors 16U",
  organizationName: "Sunset Beach Club",
  person: { personId: me, displayName: "Mara Lewis" },
  actingAsGuardian: false,
  state: "sealed",
  publishedAt: "2026-11-28T02:00:00.000Z",
  ...over,
});

describe("tryouts", () => {
  it("says where each person stands: open, signed up, closed", () => {
    const open = tryout();
    const [junior, self] = [open.people[0]!, open.people[1]!];
    expect(tryoutState(open, self)).toBe("open");
    expect(tryoutState(open, junior)).toBe("signed-up");
    const closed = tryout({ signupOpen: false });
    expect(tryoutState(closed, self)).toBe("closed");
    expect(tryoutState(closed, junior)).toBe("closed-signed-up");
    expect(tryoutStateWords("signed-up", self)).toBe("You’re signed up");
    expect(tryoutStateWords("closed-signed-up", junior)).toBe(
      "Remy is signed up",
    );
    expect(tryoutStateWords("closed", self)).toBe("Sign-up is closed");
  });

  it("shows the person first and their juniors after, or only the junior they act for", () => {
    expect(peopleFor(tryout(), null).map((person) => person.personId)).toEqual([
      me,
      remy,
    ]);
    expect(peopleFor(tryout(), remy).map((person) => person.personId)).toEqual([
      remy,
    ]);
  });

  it("names the place and the zone of the time", () => {
    expect(
      placeLine({ venueName: "Sunset Beach Club", placeNote: "Courts 1–4" }),
    ).toBe("Sunset Beach Club · Courts 1–4");
    expect(placeLine({})).toBeUndefined();
    expect(
      timeRange(
        "2026-12-13T17:00:00.000Z",
        "2026-12-13T19:00:00.000Z",
        "America/Los_Angeles",
      ),
    ).toBe("9:00 AM – 11:00 AM PST");
  });
});

describe("results and notices", () => {
  it("never names a team on a sealed card", () => {
    expect(resultCardLine(card())).toBe(
      "Your result is sealed. Open it when you’re ready.",
    );
    expect(
      resultCardLine(
        card({
          actingAsGuardian: true,
          person: { personId: remy, displayName: "Remy Lewis" },
        }),
      ),
    ).toBe("Remy’s result is sealed. Open it when you’re ready.");
  });

  it("tells a junior their guardian got it too, and a guardian that the junior did", () => {
    expect(sealedCompanionLine(card(), true)).toBe(
      "Your parent or guardian got this too and can open it with you.",
    );
    expect(sealedCompanionLine(card(), false)).toBeUndefined();
    expect(
      sealedCompanionLine(
        card({
          actingAsGuardian: true,
          person: { personId: remy, displayName: "Remy Lewis" },
        }),
        false,
      ),
    ).toBe("Remy got this too. You can open it together.");
  });

  it("sends the results notice to the result and the quiet ones to the team", () => {
    const base: Notice = {
      id: "00000000-0000-4000-8000-0000000000d1",
      kind: "results",
      title: "Tryout results are in",
      body: "Sunset Juniors 16U",
      aboutPersonId: me,
      resultId: "r1",
      createdAt: "2026-11-28T02:00:00.000Z",
    };
    expect(noticeHref(base)).toBe("/app/teams/results/r1");
    expect(
      noticeHref({
        ...base,
        kind: "moved",
        title: "You’ve moved to Swell",
        teamId: "t2",
      }),
    ).toBe(`/app/teams/t2?for=${me}`);
    const older = { ...base, id: "old", createdAt: "2026-11-01T00:00:00.000Z" };
    const junior = { ...base, id: "junior", aboutPersonId: remy };
    expect(noticesFor([older, base, junior], null).map((n) => n.id)).toEqual([
      base.id,
      junior.id,
      "old",
    ]);
    expect(noticesFor([older, base, junior], remy).map((n) => n.id)).toEqual([
      "junior",
    ]);
  });

  it("replays the reveal from the result the team page names", () => {
    expect(replayHref({ resultId: card().resultId })).toBe(
      `/app/teams/results/${card().resultId}?replay=1`,
    );
    expect(replayHref({})).toBeUndefined();
  });

  it("offers Message coach only when the club can be messaged", () => {
    expect(
      messageClubHref({ club: { slug: "south bay", name: "South Bay" } }),
    ).toBe("/app/messages?club=south%20bay");
    expect(messageClubHref({})).toBeUndefined();
  });

  it("times the sealed card in the program's zone, naming it when it is not the viewer's", () => {
    const at = card().publishedAt;
    expect(
      publishedLine(at, "America/Los_Angeles", "America/Los_Angeles"),
    ).toBe("Published Fri, Nov 27, 6:00 PM");
    expect(publishedLine(at, "America/Los_Angeles", "America/New_York")).toBe(
      "Published Fri, Nov 27, 6:00 PM PST",
    );
  });
});

describe("team identity", () => {
  it("sets a name with a digit in the UI face, never Jost", () => {
    expect(nameHasDigits("Tide")).toBe(false);
    expect(nameHasDigits("16U Swell")).toBe(true);
  });

  it("maps all eight colours to tokens, never Solar", () => {
    expect(Object.keys(TEAM_COLOURS)).toHaveLength(8);
    for (const { token } of Object.values(TEAM_COLOURS)) {
      expect(token).toMatch(/^var\(--td-/);
      expect(token).not.toMatch(/solar|live/);
    }
    expect(teamColour("tide").label).toBe("Tide");
  });
});
