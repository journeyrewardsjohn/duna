import { describe, expect, it } from "vitest";
import {
  momentsCardSchema,
  type MomentsShareOptions,
} from "../../contracts/moments";
import {
  momentsBuildCard,
  momentsCardName,
  momentsShareRefusal,
  type MomentsCardFacts,
  type MomentsCardPerson,
} from "./card";
import {
  momentsForEveryday,
  momentsForMatch,
  momentsForMembershipJoined,
  momentsForPlacing,
  momentsForRatingHistory,
} from "./rules";

const at = "2026-12-05T17:00:00.000Z";
const MATCH = "30000000-0000-4000-8000-000000000001";
const DIVISION = "30000000-0000-4000-8000-000000000002";
const off: MomentsShareOptions = { showRating: false, hideOpponents: false };
const club = {
  id: "30000000-0000-4000-8000-000000000009",
  name: "Sunset Beach Club",
  colour: "#1F6F78",
  monogram: "SB",
};

const adult = (
  displayName: string,
  publiclyNamed = true,
): MomentsCardPerson => ({
  displayName,
  isMinor: false,
  publiclyNamed,
});
const junior = (
  givenName: string,
  familyName: string,
  publiclyNamed = true,
): MomentsCardPerson => ({
  givenName,
  familyName,
  displayName: `${givenName} ${familyName}`,
  isMinor: true,
  publiclyNamed,
});

const won = momentsForMatch({
  matchId: MATCH,
  confirmed: true,
  won: true,
  occurredAt: at,
  teamSize: 2,
  own: { names: ["Mara Lewis", "Theo Park"] },
  opponents: { names: ["Noa Williams", "Sam Rivera"] },
  sets: [
    [21, 18],
    [21, 16],
  ],
  event: "Sunset Open",
  division: "Women's Open",
  organization: club,
})[0]!;

function matchFacts(
  over: {
    owner?: MomentsCardPerson;
    partner?: MomentsCardPerson;
    opponents?: [MomentsCardPerson, MomentsCardPerson];
    teamSize?: number;
    teams?: [string, string];
  } = {},
): MomentsCardFacts {
  const owner = over.owner ?? adult("Mara Lewis");
  return {
    owner,
    confirmed: true,
    teamSize: over.teamSize ?? 2,
    event: "Sunset Open",
    division: "Women's Open",
    team: over.teams?.[0] ?? "Mara Lewis / Theo Park",
    sides: [
      {
        ...(over.teams ? { teamName: over.teams[0] } : {}),
        won: true,
        people: [owner, over.partner ?? adult("Theo Park")],
        sets: [21, 21],
      },
      {
        ...(over.teams ? { teamName: over.teams[1] } : {}),
        won: false,
        people: over.opponents ?? [adult("Noa Williams"), adult("Sam Rivera")],
        sets: [18, 16],
      },
    ],
    rating: { value: 4.62, delta: 0.06 },
    seePath: "/events/sunset-open",
  };
}

const text = (card: unknown) => JSON.stringify(card);

describe("moments share card: a match", () => {
  it("is the cleaned snapshot, in the third person", () => {
    const card = momentsBuildCard(won, matchFacts(), off);
    expect(card).toEqual({
      kind: "match-won",
      headline: "Mara Lewis / Theo Park won",
      club: { name: "Sunset Beach Club", colour: "#1F6F78", monogram: "SB" },
      event: "Sunset Open",
      division: "Women's Open",
      team: "Mara Lewis / Theo Park",
      partners: ["Theo Park"],
      dateLabel: "Dec 5, 2026",
      occurredOn: "2026-12-05",
      sides: [
        {
          won: true,
          people: [{ name: "Mara Lewis" }, { name: "Theo Park" }],
          sets: [21, 21],
        },
        {
          won: false,
          people: [{ name: "Noa Williams" }, { name: "Sam Rivera" }],
          sets: [18, 16],
        },
      ],
      seePath: "/events/sunset-open",
      accessibilityLabel:
        "Mara Lewis / Theo Park won. Sunset Open, Women's Open",
    });
    expect(momentsCardSchema.parse(card)).toEqual(card);
  });

  it("shows the owner's rating only when asked, and nobody else's", () => {
    expect(text(momentsBuildCard(won, matchFacts(), off))).not.toContain(
      "4.62",
    );
    const card = momentsBuildCard(won, matchFacts(), {
      ...off,
      showRating: true,
    });
    expect(card.rating).toEqual({ value: 4.62, delta: 0.06 });
    expect(card.sides![0]!.people[0]).toEqual({
      name: "Mara Lewis",
      rating: 4.62,
    });
    expect(card.sides![0]!.people[1]).toEqual({ name: "Theo Park" });
    expect(
      card.sides![1]!.people.every((person) => !("rating" in person)),
    ).toBe(true);
  });

  it('replaces the other side with "Opponents" when asked', () => {
    const card = momentsBuildCard(won, matchFacts(), {
      ...off,
      hideOpponents: true,
    });
    expect(card.sides![1]).toEqual({
      name: "Opponents",
      won: false,
      people: [],
      sets: [18, 16],
    });
    expect(text(card)).not.toMatch(/Noa|Rivera/);
  });

  it('calls a side "Opponents" when any of them is not named in public', () => {
    const card = momentsBuildCard(
      won,
      matchFacts({
        opponents: [adult("Noa Williams"), adult("Elena Torres", false)],
      }),
      off,
    );
    expect(card.sides![1]!.name).toBe("Opponents");
    expect(card.sides![1]!.people).toEqual([]);
    expect(text(card)).not.toMatch(/Noa|Elena/);
  });

  it("leaves out a partner who is not named in public", () => {
    const card = momentsBuildCard(
      won,
      matchFacts({ partner: adult("Theo Park", false) }),
      off,
    );
    expect(card.sides![0]!.people).toEqual([{ name: "Mara Lewis" }]);
    expect(card.headline).toBe("Mara Lewis won");
    expect(card.team).toBeUndefined();
    expect(text(card)).not.toContain("Theo");
  });

  it("names the owner even when their own profile is private", () => {
    const card = momentsBuildCard(
      won,
      matchFacts({ owner: adult("Mara Lewis", false) }),
      off,
    );
    expect(card.sides![0]!.people[0]).toEqual({ name: "Mara Lewis" });
  });

  it("leads with the team name and shows no rating on team formats", () => {
    const card = momentsBuildCard(
      won,
      matchFacts({ teamSize: 6, teams: ["Sand Sharks", "Net Results"] }),
      { ...off, showRating: true },
    );
    expect(card.headline).toBe("Sand Sharks won");
    expect(card.team).toBe("Sand Sharks");
    expect(card.sides![0]!.name).toBe("Sand Sharks");
    expect(card.sides![1]!.name).toBe("Net Results");
    expect(card.rating).toBeUndefined();
    expect(text(card)).not.toContain("4.62");
  });
});

describe("moments share card: a junior", () => {
  const mia = junior("Mia", "Lewisson");
  const facts = matchFacts({
    owner: mia,
    partner: junior("Zoe", "Parkson"),
    opponents: [junior("Ada", "Limson"), junior("Nina", "Brookson")],
  });

  it("is first name and last initial, with no rating even when asked", () => {
    const card = momentsBuildCard(won, facts, { ...off, showRating: true });
    expect(card.headline).toBe("Mia L. / Zoe P. won");
    expect(card.accessibilityLabel).toBe(
      "Mia L. / Zoe P. won. Sunset Open, Women's Open",
    );
    expect(card.sides![0]!.people).toEqual([
      { name: "Mia L." },
      { name: "Zoe P." },
    ]);
    expect(card.sides![1]!.people).toEqual([
      { name: "Ada L." },
      { name: "Nina B." },
    ]);
    expect(card.rating).toBeUndefined();
    expect(text(card)).not.toMatch(/Lewisson|Parkson|Limson|Brookson|4\.62/);
    expect(card.team).toBe("Mia L. / Zoe P.");
    expect(card.partners).toEqual(["Zoe P."]);
  });

  it("has no photo, avatar or image field at all", () => {
    const card = momentsBuildCard(won, facts, off);
    expect(text(card)).not.toMatch(/photo|avatar|image|url/i);
    expect(() =>
      momentsCardSchema.parse({ ...card, avatarUrl: "https://x.test/a.jpg" }),
    ).toThrow();
  });

  it("drops a junior's team name on a team format too", () => {
    const card = momentsBuildCard(
      won,
      matchFacts({
        owner: mia,
        teamSize: 6,
        teams: ["Sunset 16U Black", "Pier 16U"],
      }),
      off,
    );
    expect(card.team).toBeUndefined();
    expect(card.sides![0]!.name).toBeUndefined();
    expect(card.headline).toBe("Mia L. won");
  });

  it("can be shared by a verified guardian only", () => {
    const base = { moment: won, facts };
    expect(momentsShareRefusal({ ...base, actor: "owner" })).toBe(
      "guardian-only",
    );
    expect(momentsShareRefusal({ ...base, actor: "guardian" })).toBeUndefined();
    expect(momentsCardName(mia)).toBe("Mia L.");
    expect(
      momentsCardName({
        displayName: "Mia",
        isMinor: true,
        publiclyNamed: true,
      }),
    ).toBe("Mia");
  });
});

describe("moments share card: refusals", () => {
  const facts = matchFacts();

  it("refuses a moment whose share is none", () => {
    const checkedIn = momentsForEveryday({
      kind: "checked-in",
      id: "s1",
      title: "You are checked in",
      occurredAt: at,
    })[0]!;
    expect(
      momentsShareRefusal({ moment: checkedIn, facts, actor: "owner" }),
    ).toBe("not-shareable");
  });

  it("refuses an unconfirmed result", () => {
    expect(
      momentsShareRefusal({
        moment: won,
        facts: { ...facts, confirmed: false },
        actor: "owner",
      }),
    ).toBe("not-confirmed");
  });

  it("allows an adult's own confirmed, shareable moment", () => {
    expect(
      momentsShareRefusal({ moment: won, facts, actor: "owner" }),
    ).toBeUndefined();
  });
});

describe("moments share card: places, rating, membership", () => {
  const placed = (place: number, shared = false) =>
    momentsForPlacing({
      divisionId: DIVISION,
      place,
      shared,
      final: true,
      occurredAt: at,
      event: "Sunset Open",
      division: "Women's Open",
      fieldSize: 16,
      reached: "semi-final",
      prizeLabel: "$400",
      organization: club,
    })[0]!;
  const facts: MomentsCardFacts = {
    owner: adult("Noa Williams"),
    confirmed: true,
    teamSize: 2,
    event: "Sunset Open",
    division: "Women's Open",
    team: "Noa Williams / Sam Rivera",
    seePath: "/events/sunset-open/results",
  };

  it('reads "Noa Williams won. Sunset Open, Women\'s Open, 1st place"', () => {
    const card = momentsBuildCard(placed(1), facts, off);
    expect(card.accessibilityLabel).toBe(
      "Noa Williams won. Sunset Open, Women's Open, 1st place",
    );
    expect(card.medal).toEqual({
      metal: "gold",
      place: 1,
      shared: false,
      label: "1st",
      fieldSize: 16,
      marks: [],
    });
    const mine = momentsBuildCard(
      placed(1),
      { ...facts, owner: junior("Noa", "Williams") },
      off,
    );
    expect(mine.accessibilityLabel).toBe(
      "Noa W. won. Sunset Open, Women's Open, 1st place",
    );
  });

  it("carries a shared medal and its marks, and never the prize", () => {
    const card = momentsBuildCard(placed(3, true), facts, off);
    expect(card.headline).toBe("Noa Williams finished 3rd, shared");
    expect(card.medal).toMatchObject({
      metal: "bronze",
      label: "3rd, shared",
      marks: ["Semi-finalist"],
    });
    expect(text(card)).not.toMatch(/\$|400|prize/i);
    // With no partner named, a doubles place is the owner's alone.
    expect(card.team).toBeUndefined();
    expect(card.partners).toBeUndefined();
  });

  it('names a public partner beside the owner: "Noa Williams / Sam Rivera won"', () => {
    const card = momentsBuildCard(
      placed(1),
      { ...facts, partners: [adult("Sam Rivera")] },
      off,
    );
    expect(card.headline).toBe("Noa Williams / Sam Rivera won");
    expect(card.team).toBe("Noa Williams / Sam Rivera");
    expect(card.partners).toEqual(["Sam Rivera"]);
    expect(card.accessibilityLabel).toBe(
      "Noa Williams / Sam Rivera won. Sunset Open, Women's Open, 1st place",
    );
    const third = momentsBuildCard(
      placed(3, true),
      { ...facts, partners: [junior("Sam", "Riverason")] },
      off,
    );
    expect(third.headline).toBe("Noa Williams / Sam R. finished 3rd, shared");
    expect(text(third)).not.toContain("Riverason");
  });

  it("leaves a hidden or unnamed partner off a place", () => {
    const card = momentsBuildCard(
      placed(1),
      { ...facts, partners: [adult("Sam Rivera", false)] },
      off,
    );
    expect(card.headline).toBe("Noa Williams won");
    expect(card.partners).toBeUndefined();
    expect(text(card)).not.toContain("Sam");
  });

  it("carries the club's logo only as an https address", () => {
    const logo = "https://files.duna.test/brand/logo-square-dark.png";
    expect(
      momentsBuildCard(placed(1), { ...facts, clubLogoUrl: logo }, off).club,
    ).toEqual({ ...club, id: undefined, logoUrl: logo });
    expect(
      momentsBuildCard(
        placed(1),
        { ...facts, clubLogoUrl: "data:image/png;base64,AAAA" },
        off,
      ).club?.logoUrl,
    ).toBeUndefined();
    expect(() =>
      momentsCardSchema.parse({
        ...momentsBuildCard(placed(1), facts, off),
        club: { name: "Sunset Beach Club", logoUrl: "http://x.test/a.png" },
      }),
    ).toThrow();
  });

  it("never carries money, credits or health, whatever the moment says", () => {
    for (const card of [
      momentsBuildCard(placed(1), facts, {
        showRating: true,
        hideOpponents: true,
      }),
      momentsBuildCard(won, matchFacts(), {
        showRating: true,
        hideOpponents: false,
      }),
    ]) {
      expect(text(card)).not.toMatch(
        /minor|amount|price|currency|credit|\$|paid|refund|health|heart|sleep|weight/i,
      );
      expect(Object.keys(card).sort()).toEqual(
        Object.keys(card)
          .filter((key) => key in momentsCardSchema.shape)
          .sort(),
      );
    }
  });

  it("shows a rating milestone's number only when the owner asks", () => {
    const milestone = momentsForRatingHistory(
      [{ at, before: 3.95, after: 4.03 }],
      { personId: DIVISION, isJunior: false },
    )[0]!;
    const ratingFacts: MomentsCardFacts = {
      owner: adult("Mara Lewis"),
      confirmed: true,
      rating: { value: 4.03, delta: 0.08 },
      seePath: "/",
    };
    const hidden = momentsBuildCard(milestone, ratingFacts, off);
    expect(hidden.headline).toBe("Mara Lewis reached a rating milestone");
    expect(hidden.rating).toBeUndefined();
    expect(text(hidden)).not.toContain("4.0");
    const shown = momentsBuildCard(milestone, ratingFacts, {
      ...off,
      showRating: true,
    });
    expect(shown.headline).toBe("Mara Lewis reached 4.03");
    expect(shown.rating?.value).toBe(4.03);
  });

  it("shows a member number for an adult and not for a junior", () => {
    const joined = momentsForMembershipJoined({
      membershipId: DIVISION,
      memberNumber: "0418",
      occurredAt: at,
      organization: club,
    })[0]!;
    const memberFacts = (owner: MomentsCardPerson): MomentsCardFacts => ({
      owner,
      confirmed: true,
      memberNumber: "0418",
      seePath: "/",
    });
    const card = momentsBuildCard(
      joined,
      memberFacts(adult("Mara Lewis")),
      off,
    );
    expect(card.headline).toBe("Mara Lewis joined Sunset Beach Club");
    expect(card.memberNumber).toBe("0418");
    expect(card.club?.colour).toBe("#1F6F78");
    expect(
      momentsBuildCard(joined, memberFacts(junior("Mia", "Lewis")), off)
        .memberNumber,
    ).toBeUndefined();
  });
});
