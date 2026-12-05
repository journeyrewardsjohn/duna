import { momentsDemoMoments } from "@duna/core/demo/moments";
import { describe, expect, it } from "vitest";
import {
  momentCardFormat,
  momentPowder,
  momentShareCard,
  momentTone,
} from "@/lib/moment-share";
import { nextMoment, presentMoment } from "./moments-model";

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
