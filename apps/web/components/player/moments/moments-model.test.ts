import { momentsDemoMoments } from "@duna/core/demo/moments";
import { describe, expect, it } from "vitest";
import {
  momentCardFormat,
  momentCardKicker,
  momentCardLook,
  momentCardTeam,
  momentPowder,
  momentShareCard,
  momentTone,
} from "@/lib/moment-share";
import { shelfCountWords } from "./medal-shelf";
import { nextMoment, presentMoment, ringLevelUp } from "./moments-model";

const moments = momentsDemoMoments(new Date("2026-12-05T20:00:00Z"));
const of = (kind: string) => moments.find((moment) => moment.kind === kind)!;

describe("presentMoment", () => {
  it("throws a full bloom for a division win and leads with sharing", () => {
    const look = presentMoment(of("division-won") as never);
    expect(look).toMatchObject({ mark: "rally", powderPx: 440, medal: true });
    expect(look.share).toBe("lead");
  });

  it("makes a lifted win a larger burst", () => {
    const won = of("match-won");
    const look = presentMoment(won as never);
    expect(look.powderPx).toBe(won.lift ? 400 : 320);
  });

  it("never throws dust on a loss or a finished season", () => {
    for (const kind of ["match-lost", "season-over"]) {
      const look = presentMoment(of(kind) as never);
      expect(look).toMatchObject({ mark: "step-back", powderPx: 0 });
      expect(look.share).toBe("quiet");
    }
  });

  it("gives everyday moments a puff and nothing to share", () => {
    expect(presentMoment(of("checked-in") as never)).toMatchObject({
      powderPx: 180,
      share: "none",
    });
  });

  it("uses the club's colour on a membership, never Solar", () => {
    const joined = of("membership-joined");
    expect(presentMoment(joined as never).colours?.[0]).toBe(
      joined.organization?.colour?.toLowerCase(),
    );
    const solar = {
      ...joined,
      organization: { ...joined.organization!, colour: "#F2542D" },
    };
    expect(presentMoment(solar as never).colours).toBeUndefined();
  });
});

describe("which layer a moment takes", () => {
  it("gives a burst or a bloom the whole screen and keeps a puff small", () => {
    for (const moment of moments) {
      const look = presentMoment(moment as never);
      expect(look.layer, moment.kind).toBe(
        moment.size === "puff" ? "note" : "screen",
      );
    }
    expect(presentMoment(of("checked-in") as never).layer).toBe("note");
    expect(presentMoment(of("division-won") as never).layer).toBe("screen");
    expect(presentMoment(of("match-won") as never).layer).toBe("screen");
  });

  it("warms the ground for a win and cools it, with no dust, for a loss", () => {
    expect(presentMoment(of("match-won") as never).ground).toBe("golden");
    expect(presentMoment(of("division-won") as never).ground).toBe("golden");
    for (const kind of ["match-lost", "season-over"]) {
      const look = presentMoment(of(kind) as never);
      expect(look).toMatchObject({
        layer: "screen",
        ground: "tide",
        powderPx: 0,
        mark: "step-back",
      });
    }
  });

  it("gives silver and bronze their own grounds, and a place without a medal Tide", () => {
    const placed = moments.filter((moment) => moment.kind === "placed");
    const bronze = placed.find((moment) => moment.medal?.metal === "bronze")!;
    const plain = placed.find((moment) => moment.medal?.metal === null)!;
    expect(presentMoment(bronze as never).ground).toBe("bronze");
    expect(
      presentMoment({
        ...bronze,
        medal: { ...bronze.medal, metal: "silver", place: 2 },
      } as never),
    ).toMatchObject({ ground: "silver", powderTone: "salt" });
    expect(presentMoment(plain as never)).toMatchObject({
      layer: "screen",
      ground: "tide",
      powderPx: 0,
    });
  });

  it("turns the ground the club's colour on a membership, never Solar", () => {
    const joined = of("membership-joined");
    expect(presentMoment(joined as never).ground).toBe("club");
    expect(
      presentMoment({
        ...joined,
        organization: { ...joined.organization, colour: "#F2542D" },
      } as never).ground,
    ).toBe("golden");
  });

  it("keeps Night court when the next thing matters more", () => {
    expect(presentMoment(of("advanced") as never)).toMatchObject({
      ground: "night",
      powderTone: "tide",
    });
  });
});

describe("the medal shelf", () => {
  it("counts only the metals the person holds", () => {
    expect(shelfCountWords({ gold: 2, silver: 0, bronze: 1 })).toBe(
      "2 gold, 1 bronze",
    );
    expect(shelfCountWords({ gold: 0, silver: 0, bronze: 0 })).toBe("");
  });
});

describe("nextMoment", () => {
  it("is the newest moment not shown on this device", () => {
    expect(nextMoment(moments as never, new Set())?.key).toBe(moments[0]!.key);
    expect(nextMoment(moments as never, new Set([moments[0]!.key]))?.key).toBe(
      moments[1]!.key,
    );
    expect(
      nextMoment(moments as never, new Set(moments.map((m) => m.key))),
    ).toBeUndefined();
  });
});

describe("the shared card", () => {
  const card = {
    kind: "division-won" as const,
    headline: "Mara Lewis won",
    club: { name: "South Bay Volleyball Club", colour: "#1F5F5B" },
    event: "Sunset Open",
    division: "Mixed Open",
    dateLabel: "Dec 5, 2026",
    occurredOn: "2026-12-05",
    sides: [
      { won: true, people: [{ name: "Mara Lewis" }], sets: [21, 21] },
      { name: "Opponents", people: [], sets: [18, 19] },
    ],
    medal: {
      metal: "gold" as const,
      place: 1,
      shared: false,
      label: "1st",
      marks: [],
    },
    seePath: "/events/sunset-open/results",
    accessibilityLabel: "Mara Lewis won. Sunset Open, Mixed Open, 1st place",
  };

  it("draws the medal, the event and the score, with no rating by default", () => {
    const drawn = momentShareCard(card);
    expect(drawn).toMatchObject({
      moment: "placed",
      place: 1,
      club: "South Bay Volleyball Club",
      score: "21-18, 21-19",
    });
    expect(drawn.detail).toBe("Sunset Open · Mixed Open · Dec 5, 2026");
    expect(JSON.stringify(drawn)).not.toMatch(/rating/);
  });

  it("leads with the team: both partners, or the team's name on fours and sixes", () => {
    const pair = {
      ...card,
      kind: "match-won" as const,
      medal: undefined,
      sides: [
        {
          won: true,
          people: [{ name: "Mara Lewis" }, { name: "Jo Park" }],
          sets: [21, 21],
        },
        card.sides[1]!,
      ],
    };
    expect(momentCardTeam(pair)).toBe("Mara Lewis / Jo Park");
    expect(momentCardLook(pair)).toMatchObject({
      team: "Mara Lewis / Jo Park",
      kicker: "Match won",
      clubColour: "#1F5F5B",
    });
    expect(momentCardTeam({ ...pair, team: "Sand Sharks" })).toBe(
      "Sand Sharks",
    );
    // A side the snapshot names as a team keeps that name.
    expect(
      momentCardTeam({
        ...pair,
        sides: [{ ...pair.sides[0]!, name: "Net Profit" }, pair.sides[1]!],
      }),
    ).toBe("Net Profit");
    // Nobody is added that the snapshot left out.
    expect(momentCardTeam({ ...card, sides: undefined })).toBeUndefined();
    expect(momentShareCard(pair).detail).not.toContain("Jo Park");
  });

  it("says the place in words, shared or not", () => {
    expect(momentCardKicker(card)).toBe("1st place");
    const third = {
      ...card,
      sides: undefined,
      headline: "Mara Lewis finished 3rd, shared",
      medal: {
        ...card.medal,
        metal: "bronze" as const,
        place: 3,
        shared: true,
        label: "3rd, shared",
      },
    };
    // The sentence already says it; with a team named, the words lead.
    expect(momentCardKicker(third)).toBeUndefined();
    expect(momentCardKicker({ ...third, team: "Sand Sharks" })).toBe(
      "3rd place, shared",
    );
    expect(momentCardLook({ ...third, team: "Sand Sharks" }).shared).toBe(true);
  });

  it("carries nothing the snapshot does not: no rating, no money, no logo", () => {
    const look = JSON.stringify(momentCardLook(card));
    expect(look).not.toMatch(/rating|\$|logo/i);
  });

  it("sets a place's partners in large type, as the server named them", () => {
    const place = {
      ...card,
      sides: undefined,
      team: "Mara Lewis / Theo Park",
      partners: ["Theo Park"],
    };
    expect(momentCardLook(place)).toMatchObject({
      team: "Mara Lewis / Theo Park",
      kicker: "1st place",
    });
  });

  it("draws the club's logo only once the server has fetched it", () => {
    const withLogo = {
      ...card,
      club: { ...card.club, logoUrl: "https://files.duna.test/logo.png" },
    };
    // The snapshot's address is never handed to the renderer as it is.
    expect(momentCardLook(withLogo).clubLogo).toBeUndefined();
    expect(
      momentCardLook(withLogo, "data:image/png;base64,AAAA").clubLogo,
    ).toBe("data:image/png;base64,AAAA");
  });

  it("has a cloud for a win and none for a quiet moment or a plain place", () => {
    expect(momentPowder(card)).toBeGreaterThan(0);
    expect(momentPowder({ ...card, kind: "match-lost" })).toBeUndefined();
    expect(
      momentPowder({
        ...card,
        kind: "placed",
        medal: { ...card.medal, metal: null, place: 5, label: "5th" },
      }),
    ).toBeUndefined();
  });

  it("uses the club's colour as a tone unless it is Solar", () => {
    expect(momentTone(card)).toBe("#1F5F5B");
    expect(
      momentTone({ ...card, club: { name: "Club", colour: "#f2542d" } }),
    ).toBeUndefined();
  });

  it("falls back to the link preview size for an unknown format", () => {
    expect(momentCardFormat("story")).toBe("story");
    expect(momentCardFormat("square")).toBe("square");
    expect(momentCardFormat("huge")).toBe("link");
    expect(momentCardFormat(null)).toBe("link");
  });
});

describe("level-ups belong to the ring", () => {
  it("are never laid over the page, and play once per level", () => {
    const level = of("rating-milestone");
    expect(level.key).toBe("rating-milestone:whole:4");
    expect(nextMoment([level] as never, new Set())).toBeUndefined();
    const up = ringLevelUp([level] as never);
    expect(up).toMatchObject({ level: 4, keys: [level.key] });
    expect(ringLevelUp([level] as never, new Set([level.key]))).toBeNull();
  });
});
