/**
 * Which presentation each moment gets, once-only, the still, what sharing
 * offers for each share mode, and the medal shelf. The fixtures are the
 * demo club's (one moment of every kind), the same ones the API's contract
 * tests check against the rules.
 */
import {
  momentsDemoIds,
  momentsDemoMoments,
  momentsDemoShelf,
  momentsDemoStaffMoments,
} from "@duna/core/demo/moments";
import { describe, expect, it } from "vitest";
import {
  bloomReach,
  canOfferShare,
  everydayKey,
  momentGround,
  takesScreen,
  teamMadeKey,
  resultShareKeys,
  momentPlan,
  nextMoment,
  parseKeys,
  ringLevelUp,
  ratingNumber,
  shareActions,
  shareEntry,
  shareFileName,
  shareToggles,
  shareUrls,
  shelfView,
  stillFor,
  withKeys,
  type Moment,
  type MomentsShelf,
} from "./moments-model";

const now = new Date("2026-12-05T18:00:00.000Z");
const demo = momentsDemoMoments(now) as unknown as Moment[];
const of = (kind: string, where?: (moment: Moment) => boolean) => {
  const found = demo.find(
    (moment) => moment.kind === kind && (where ? where(moment) : true),
  );
  if (!found) throw new Error(`no demo moment of kind ${kind}`);
  return found;
};
const plan = (kind: string, where?: (moment: Moment) => boolean) => {
  const made = momentPlan(of(kind, where));
  if (!made) throw new Error(`no plan for ${kind}`);
  return made;
};

describe("which presentation a moment gets", () => {
  it("a win is a rally with the server's burst, lifted with its reason", () => {
    const won = plan("match-won");
    expect(won.stage).toBe("rally");
    expect(won.powder?.amount).toBe("burst");
    expect(won.haptic).toBe(true);
    expect(won.share).toBe("lead");
    const lifted = momentPlan({
      ...of("match-won"),
      lift: true,
      reasons: ["upset", "deciding-set"],
    });
    expect(lifted?.powder?.lift).toBe(true);
    expect(lifted?.reason).toBe("An upset · Won in the deciding set");
  });

  it("advancing, a streak, a first match and a finished program rally", () => {
    for (const kind of [
      "advanced",
      "streak",
      "first-match",
      "program-finished",
      "league-won",
      "team-made",
    ]) {
      const made = plan(kind);
      expect(made.stage, kind).toBe("rally");
      expect(made.powder, kind).not.toBeNull();
    }
    expect(plan("league-won").powder?.amount).toBe("bloom");
    // A club's own moment throws the club's colour.
    expect(plan("program-finished").powder?.clubColour).toBe("#1F6F78");
  });

  it("a loss and a season over step back: no dust, no haptic, the next thing", () => {
    for (const kind of ["match-lost", "season-over"]) {
      const made = plan(kind);
      expect(made.stage, kind).toBe("step-back");
      expect(made.powder, kind).toBeNull();
      expect(made.haptic, kind).toBe(false);
      expect(made.next?.label, kind).toBeTruthy();
    }
    expect(plan("match-lost").share).toBe("quiet");
  });

  it("never celebrates a loss even if a size arrives with it", () => {
    const wrong = momentPlan({
      ...of("match-lost"),
      size: "bloom",
      lift: true,
    });
    expect(wrong).toMatchObject({
      stage: "step-back",
      powder: null,
      haptic: false,
    });
  });

  it("gold blooms, silver and bronze burst, 4th down is a place chip", () => {
    const gold = plan("division-won");
    expect(gold.stage).toBe("medal");
    expect(gold.powder?.amount).toBe("bloom");
    expect(gold.medal).toMatchObject({ metal: "gold", label: "1st" });
    expect(gold.medal?.marks).toEqual(["Pool winner"]);
    expect(gold.prize).toBe("$400");

    const bronze = plan("placed", (moment) => moment.medal?.metal === "bronze");
    expect(bronze.stage).toBe("medal");
    expect(bronze.powder?.amount).toBe("burst");
    expect(bronze.medal?.label).toBe("3rd, shared");
    expect(bronze.medal?.marks).toEqual([
      "Semi-finalist",
      "Personal best finish",
    ]);
    expect(bronze.share).toBe("lead");

    const fifth = plan("placed", (moment) => moment.medal?.metal === null);
    expect(fifth.stage).toBe("place");
    expect(fifth.powder).toBeNull();
    expect(fifth.haptic).toBe(false);
    expect(fifth.medal?.label).toBe("5th, shared");
    expect(fifth.share).toBe("quiet");
  });

  it("a rating milestone is a bloom with the number landing", () => {
    const rating = plan("rating-milestone");
    expect(rating.stage).toBe("rating");
    expect(rating.powder).toMatchObject({ amount: "bloom", tone: "tide" });
    expect(rating.number).toBe("4.0");
    expect(
      ratingNumber({
        key: "rating-milestone:best:2026-W49",
        title: "A new best",
        detail: "Your rating is now 4.12.",
      }),
    ).toBe("4.12");
  });

  it("a membership is the club's card in the club's colour", () => {
    const joined = plan("membership-joined");
    expect(joined.stage).toBe("membership");
    expect(joined.powder?.clubColour).toBe("#1F6F78");
  });

  it("everyday kinds are a puff with nothing to share; staff kinds are not the Player's", () => {
    for (const kind of [
      "checked-in",
      "booking-confirmed",
      "credits-added",
      "team-complete",
      "pick-won",
      "first-film",
    ]) {
      expect(plan(kind), kind).toMatchObject({
        stage: "puff",
        powder: { amount: "puff", lift: false },
        haptic: false,
        share: "none",
      });
    }
    for (const staff of momentsDemoStaffMoments(now, {
      ownOnly: false,
      paidState: true,
    }))
      expect(momentPlan(staff as unknown as Moment), staff.kind).toBeNull();
  });

  it("every demo moment gets a plan, and powder only when the server sent a size", () => {
    for (const moment of demo) {
      const made = momentPlan(moment);
      expect(made, moment.kind).not.toBeNull();
      if (moment.size === "none") expect(made?.powder, moment.key).toBeNull();
    }
  });
});

describe("once only", () => {
  it("presents the newest unseen moment and never one it has shown", () => {
    const first = nextMoment(demo, new Set());
    expect(first?.key).toBe(`division-won:${momentsDemoIds.openDivision}`);
    const seen = new Set([first!.key]);
    const second = nextMoment(demo, seen);
    expect(second?.key).not.toBe(first?.key);
    expect(nextMoment(demo, new Set(demo.map((moment) => moment.key)))).toBe(
      undefined,
    );
  });

  it("a level-up is the ring's, once per level: the host never lays it over the app", () => {
    const level = demo.find(
      (moment) => moment.key === "rating-milestone:whole:4",
    )!;
    const higher = { ...level, key: "rating-milestone:whole:5" };
    expect(nextMoment([level], new Set())).toBe(undefined);
    // The highest unseen level, and every key that one celebration settles.
    const up = ringLevelUp([level, higher], new Set());
    expect(up?.level).toBe(5);
    expect(up?.keys).toEqual([
      "rating-milestone:whole:5",
      "rating-milestone:whole:4",
    ]);
    // Seen here (or on the server, so not pending): never again.
    expect(ringLevelUp([level, higher], new Set(up!.keys))).toBeNull();
    expect(ringLevelUp([], new Set())).toBeNull();
  });

  it("leaves everyday puffs to the screens that confirm them", () => {
    const everyday = demo.filter(
      (moment) => momentPlan(moment)?.stage === "puff",
    );
    expect(everyday.length).toBeGreaterThan(0);
    expect(nextMoment(everyday, new Set())).toBe(undefined);
    expect(everydayKey("booking-confirmed", "b1")).toBe("booking-confirmed:b1");
  });

  it("the device's record survives a bad store and stays bounded", () => {
    expect(parseKeys(null)).toEqual([]);
    expect(parseKeys("not json")).toEqual([]);
    expect(parseKeys('["a", 3, "b"]')).toEqual(["a", "b"]);
    expect(withKeys(["a", "b"], ["b", "c"])).toEqual(["a", "b", "c"]);
    expect(withKeys(["a", "b", "c"], ["d"], 2)).toEqual(["c", "d"]);
  });

  it("reduced motion and Low Power Mode both get the still", () => {
    expect(stillFor({ reduceMotion: false, lowPower: false })).toBe(false);
    expect(stillFor({ reduceMotion: true, lowPower: false })).toBe(true);
    expect(stillFor({ reduceMotion: false, lowPower: true })).toBe(true);
  });
});

describe("sharing", () => {
  it("lead is the primary action, quiet an icon, none nothing", () => {
    expect(shareEntry("lead")).toBe("primary");
    expect(shareEntry("quiet")).toBe("icon");
    expect(shareEntry("none")).toBe("none");
  });

  it("offers the link, the image, the animation and a way to stop", () => {
    const keys = (input: Parameters<typeof shareActions>[0]) =>
      shareActions(input).map((action) => action.key);
    const ready = { hasLink: true, animation: true, files: true } as const;
    expect(keys({ share: "lead", ...ready })).toEqual([
      "link",
      "image",
      "animation",
      "stop",
    ]);
    expect(keys({ share: "quiet", ...ready })).toEqual([
      "link",
      "image",
      "animation",
      "stop",
    ]);
    // No cloud, no animation (the GIF is a 404).
    expect(keys({ share: "quiet", ...ready, animation: false })).toEqual([
      "link",
      "image",
      "stop",
    ]);
    // A phone whose system sheet cannot carry a file.
    expect(keys({ share: "lead", ...ready, files: false })).toEqual([
      "link",
      "stop",
    ]);
    expect(keys({ share: "none", ...ready })).toEqual([]);
    expect(keys({ share: "lead", ...ready, hasLink: false })).toEqual([]);
  });

  it("builds the page, the 9:16 image and the animation from the token's path", () => {
    expect(shareUrls("https://duna.coach/", "/s/abc_DEF-123")).toEqual({
      page: "https://duna.coach/s/abc_DEF-123",
      story: "https://duna.coach/s/abc_DEF-123/card?f=story",
      square: "https://duna.coach/s/abc_DEF-123/card?f=square",
      animation: "https://duna.coach/s/abc_DEF-123/card.gif",
    });
    expect(shareFileName("abc/../x", "story")).toBe("duna-abcx.png");
    expect(shareFileName("tok", "animation")).toBe("duna-tok.gif");
  });

  it("rating and opponents toggles only where the card could carry them", () => {
    expect(shareToggles("match-won")).toEqual({
      rating: true,
      opponents: true,
    });
    expect(shareToggles("rating-milestone")).toEqual({
      rating: true,
      opponents: false,
    });
    expect(shareToggles("placed")).toEqual({ rating: false, opponents: false });
    // A result tries its own key, then "first match" (which stands in).
    expect(resultShareKeys("m1", true)).toEqual([
      "match-won:m1",
      "first-match:m1",
    ]);
    expect(resultShareKeys("m1", false)).toEqual([
      "match-lost:m1",
      "first-match:m1",
    ]);
  });
});

describe("the medal shelf", () => {
  const shelf = momentsDemoShelf(now) as MomentsShelf;

  it("lists medals most recent first with a count per metal", () => {
    const view = shelfView(shelf);
    expect(view).not.toBeNull();
    expect(view!.counts.map((entry) => entry.metal)).toEqual(
      (["gold", "silver", "bronze"] as const).filter(
        (metal) => shelf.counts[metal] > 0,
      ),
    );
    const times = view!.medals.map((medal) =>
      Date.parse(
        shelf.medals.find((item) => item.key === medal.key)!.occurredAt,
      ),
    );
    expect(times).toEqual([...times].sort((a, b) => b - a));
    expect(view!.accessibilityLabel).toMatch(/^Medals: \d+ gold/);
    expect(view!.medals[0]!.detail).toContain(view!.medals[0]!.label);
  });

  it("is nothing when hidden, empty or not loaded", () => {
    expect(shelfView(undefined)).toBeNull();
    expect(shelfView({ ...shelf, visible: false })).toBeNull();
    expect(
      shelfView({
        visible: true,
        medals: [],
        counts: { gold: 0, silver: 0, bronze: 0 },
      }),
    ).toBeNull();
  });
});

describe("big moments take the screen", () => {
  const plan = (moment: Moment) => {
    const made = momentPlan(moment);
    if (!made) throw new Error(`no plan for ${moment.kind}`);
    return made;
  };

  it("a burst, a bloom and the quiet ones are full screen; only a puff stays small", () => {
    for (const moment of demo) {
      const made = momentPlan(moment);
      if (!made) continue;
      const small = made.stage === "puff" || made.powder?.amount === "puff";
      expect(takesScreen(made), moment.kind).toBe(!small);
    }
    expect(takesScreen(plan(of("match-lost")))).toBe(true);
    expect(takesScreen(plan(of("season-over")))).toBe(true);
    expect(takesScreen(plan(of("checked-in")))).toBe(false);
  });

  it("the ground warms for a win, cools for a loss, and takes the metal or the club", () => {
    const ground = (kind: string, where?: (moment: Moment) => boolean) => {
      const moment = of(kind, where);
      return momentGround(moment.kind, plan(moment));
    };
    expect(ground("match-won")).toBe("golden");
    expect(ground("league-won")).toBe("golden");
    expect(ground("division-won")).toBe("golden");
    expect(ground("placed", (m) => m.medal?.metal === "bronze")).toBe("bronze");
    const bronze = of("placed", (m) => m.medal?.metal === "bronze");
    const silver = {
      ...bronze,
      medal: { ...bronze.medal!, metal: "silver" as const, place: 2 },
    };
    expect(momentGround(silver.kind, plan(silver))).toBe("silver");
    expect(ground("placed", (m) => !m.medal?.metal)).toBe("tide");
    expect(ground("match-lost")).toBe("tide");
    expect(ground("season-over")).toBe("tide");
    expect(ground("membership-joined")).toBe("club");
    expect(ground("team-made")).toBe("club");
    expect(ground("rating-milestone")).toBe("night");
    expect(ground("advanced")).toBe("night");
  });

  it("a loss and a finished season throw no dust on any ground", () => {
    for (const kind of ["match-lost", "season-over"]) {
      const made = plan(of(kind));
      expect(made.powder).toBeNull();
      expect(made.haptic).toBe(false);
    }
  });

  it("the cloud reaches past every edge and is capped on a large iPad", () => {
    const phone = { width: 402, height: 874 };
    const bloom = bloomReach(phone, { amount: "bloom", lift: false });
    const burst = bloomReach(phone, { amount: "burst", lift: false });
    const lifted = bloomReach(phone, { amount: "burst", lift: true });
    expect(burst).toBeGreaterThan(phone.height);
    expect(lifted).toBeGreaterThan(burst);
    expect(bloom).toBeGreaterThan(lifted);
    expect(
      bloomReach(
        { width: 1032, height: 1376 },
        { amount: "bloom", lift: false },
      ),
    ).toBe(1280);
  });

  it("a screen offers its own share only where the server can make the card", () => {
    expect(canOfferShare("team-made", "preview")).toBe(true);
    expect(canOfferShare("team-made", "live")).toBe(false);
    expect(canOfferShare("match-won", "live")).toBe(true);
    expect(teamMadeKey("team_1")).toBe("team-made:team_1");
    expect(of("team-made").key.startsWith("team-made:")).toBe(true);
  });
});
