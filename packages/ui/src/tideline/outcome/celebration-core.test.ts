import { describe, expect, it } from "vitest";
import { tidelineTokens } from "../tokens/tokens";
import {
  arrangePlacings,
  countUpValue,
  juniorName,
  medalFor,
  memberNumberText,
  ordinal,
  parseShareCard,
  placeLabel,
  placeWords,
  planPowder,
  POWDER_TONES,
  puffAt,
  puffPath,
  shareCardQuery,
  shareEmphasis,
  speckAt,
  toShareCard,
} from "./celebration-core";

describe("powder", () => {
  const plan = planPowder();

  it("every puff blooms out and only ever grows, then dissipates to nothing", () => {
    expect(plan.puffs).toHaveLength(12);
    for (const puff of plan.puffs) {
      expect(puffAt(puff, puff.delay - 1)).toBeNull();
      expect(puffAt(puff, puff.delay + puff.life + 1)).toBeNull();
      let last = 0;
      let peak = 0;
      for (let t = 0; t <= puff.life; t += puff.life / 40) {
        const point = puffAt(puff, puff.delay + t)!;
        expect(point.radius).toBeGreaterThanOrEqual(last);
        last = point.radius;
        peak = Math.max(peak, point.alpha);
      }
      expect(last).toBeCloseTo(puff.to, 5);
      expect(peak).toBeGreaterThan(0.3);
      expect(puffAt(puff, puff.delay + puff.life)!.alpha).toBeCloseTo(0, 5);
    }
  });

  it("goes all the way round, so the cloud has no hole, and ends when the last puff fades", () => {
    const sides = new Set(
      plan.puffs.map((puff) => Math.sign(Math.cos(puff.angle))),
    );
    expect(sides.has(1) && sides.has(-1)).toBe(true);
    expect(plan.endsAtMs).toBe(
      Math.max(
        ...plan.puffs.map((puff) => puff.delay + puff.life),
        ...plan.specks.map((speck) => speck.delay + speck.life),
      ),
    );
    // The burst is short: gone in under three seconds.
    expect(plan.endsAtMs).toBeLessThan(3000);
  });

  it("dust fades out and never comes back", () => {
    for (const speck of plan.specks) {
      const late = speckAt(speck, speck.delay + speck.life - 0.01)!;
      expect(late.alpha).toBeCloseTo(0, 3);
      expect(speckAt(speck, speck.delay + speck.life + 1)).toBeNull();
    }
  });

  it("the same seed draws the same cloud; the native path matches the stepped one", () => {
    expect(planPowder({ seed: 3 })).toEqual(planPowder({ seed: 3 }));
    const puff = plan.puffs[0]!;
    const path = puffPath(puff, 4);
    expect(path.input).toEqual([0, 0.25, 0.5, 0.75, 1]);
    expect(path.scale[0]).toBeCloseTo(1, 3);
    expect(path.scale.at(-1)).toBeCloseTo(puff.to / puff.from, 2);
    expect(path.opacity.at(-1)).toBe(0);
  });

  it("is thrown in Duna's gradients and never in Solar", () => {
    const colours = tidelineTokens.color.light as Record<string, string>;
    for (const names of Object.values(POWDER_TONES)) {
      for (const name of names) {
        expect(colours[name], name).toMatch(/^#/);
        expect(colours[name]!.toLowerCase()).not.toBe("#f2542d");
        expect(name).not.toMatch(/solar|live/);
      }
    }
  });
});

describe("places", () => {
  it("gold, silver and bronze for 1st to 3rd and nothing below", () => {
    expect([1, 2, 3, 4, 10].map(medalFor)).toEqual([
      "gold",
      "silver",
      "bronze",
      null,
      null,
    ]);
  });

  it("names ordinals the English way", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 112].map(ordinal)).toEqual(
      [
        "1st",
        "2nd",
        "3rd",
        "4th",
        "11th",
        "12th",
        "13th",
        "21st",
        "22nd",
        "23rd",
        "101st",
        "112th",
      ],
    );
    expect(placeWords(1, true)).toBe("1st place, gold medal");
    expect(placeWords(5, true)).toBe("5th place");
    expect(placeWords(1, false)).toBe("1st place, not final yet");
  });

  it("puts gold in the middle of the podium and every other place below, ties marked", () => {
    const { podium, rows } = arrangePlacings(
      [
        { place: 5, name: "E" },
        { place: 1, name: "A" },
        { place: 3, name: "C" },
        { place: 2, name: "B" },
        { place: 4, name: "D" },
        { place: 5, name: "F" },
      ],
      true,
    );
    expect(podium.map((row) => row.place)).toEqual([2, 1, 3]);
    expect(rows.map((row) => `${placeLabel(row)} ${row.name}`)).toEqual([
      "4th D",
      "T-5th E",
      "T-5th F",
    ]);
  });

  it("never builds a podium before the result is final", () => {
    const { podium, rows } = arrangePlacings(
      [
        { place: 1, name: "A" },
        { place: 2, name: "B" },
      ],
      false,
    );
    expect(podium).toEqual([]);
    expect(rows.map((row) => row.name)).toEqual(["A", "B"]);
  });
});

describe("member number count-up", () => {
  it("starts below, eases out and lands exactly on the number", () => {
    expect(countUpValue(142, 0)).toBe(102);
    expect(countUpValue(142, 700)).toBeGreaterThan(102);
    expect(countUpValue(142, 700)).toBeLessThan(142);
    expect(countUpValue(142, 1400)).toBe(142);
    expect(countUpValue(3, 0)).toBe(1);
    expect(memberNumberText(142)).toBe("No. 0142");
    expect(memberNumberText(12345)).toBe("No. 12345");
  });
});

describe("share card rules", () => {
  it("cuts a junior to first name and initial, and never shows a junior's rating", () => {
    expect(juniorName("Maya Ortega Lim")).toBe("Maya L.");
    expect(juniorName("Maya")).toBe("Maya");
    const card = toShareCard({
      moment: "match-won",
      title: "Won the final",
      showRating: true,
      sides: [
        {
          people: [
            { name: "Maya Ortega", junior: true, rating: 4.21 },
            { name: "Sam Park", rating: 5.04 },
          ],
        },
      ],
    });
    expect(card.sides[0]!.people).toEqual([
      { name: "Maya O." },
      { name: "Sam Park", rating: 5 },
    ]);
  });

  it("shows ratings only when asked", () => {
    const card = toShareCard({
      moment: "match-won",
      title: "Won",
      sides: [{ people: [{ name: "Sam Park", rating: 5.04 }] }],
    });
    expect(card.sides[0]!.people[0]).toEqual({ name: "Sam Park" });
  });

  it("drops any field with money or health in it", () => {
    const card = toShareCard({
      moment: "booking",
      title: "Booked for $40.00",
      detail: "Back from injury",
      club: "Hermosa Beach VC",
    });
    expect(card.title).toBe("Booked.");
    expect(card.detail).toBeUndefined();
    expect(card.club).toBe("Hermosa Beach VC");
    expect(
      toShareCard({ moment: "placed", title: "Won 500 credits" }).title,
    ).toBe("On the podium.");
    expect(
      toShareCard({ moment: "placed", title: "1st", detail: "Paid entry" })
        .detail,
    ).toBeUndefined();
  });

  it("keeps a score only when it looks like one, and a place only when it is one", () => {
    expect(
      toShareCard({ moment: "match-won", title: "Won", score: "21-17, 21-19" })
        .score,
    ).toBe("21-17, 21-19");
    expect(
      toShareCard({ moment: "match-won", title: "Won", score: "<b>hi</b>" })
        .score,
    ).toBeUndefined();
    expect(
      toShareCard({ moment: "placed", title: "Podium", place: 2.5 }).place,
    ).toBeUndefined();
    expect(
      toShareCard({ moment: "team-made", title: "Made it", memberNumber: 7 })
        .memberNumber,
    ).toBeUndefined();
  });

  it("holds at most two sides of six (6v6)", () => {
    const six = Array.from({ length: 8 }, (_, index) => ({
      name: `Player ${index}`,
    }));
    const card = toShareCard({
      moment: "match-won",
      title: "Won",
      sides: [{ people: six }, { people: six }, { people: six }],
    });
    expect(card.sides).toHaveLength(2);
    expect(card.sides[0]!.people).toHaveLength(6);
  });

  it("round-trips through the image URL, and a hand-made URL is held to the same rules", () => {
    const card = toShareCard({
      moment: "placed",
      title: "Gold at the Hermosa Open",
      club: "Hermosa Beach VC",
      place: 1,
      detail: "Coed AA",
      sides: [
        {
          name: "Ortega / Lim",
          people: [{ name: "Ana Ortega" }, { name: "Jo Lim" }],
        },
      ],
    });
    const back = parseShareCard(new URLSearchParams(shareCardQuery(card)));
    expect(back.card).toEqual(card);
    expect(back.format).toBe("story");
    const forged = parseShareCard(
      new URLSearchParams(
        "m=nope&t=Refund%20%2420&d=heart%20rate%20190&p0=A%7CB&f=link",
      ),
    );
    expect(forged.card.moment).toBe("match-won");
    expect(forged.card.title).toBe("Won.");
    expect(forged.card.detail).toBeUndefined();
    expect(forged.format).toBe("link");
  });

  it("leads sharing on a win, keeps it quiet on a loss, offers none on a booking", () => {
    expect(shareEmphasis("match-won")).toBe("lead");
    expect(shareEmphasis("membership")).toBe("lead");
    expect(shareEmphasis("match-lost")).toBe("quiet");
    expect(shareEmphasis("booking")).toBe("none");
  });
});
