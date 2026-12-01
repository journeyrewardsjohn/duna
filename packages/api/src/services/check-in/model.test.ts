import { describe, expect, it } from "vitest";
import type { CheckInMatch } from "../../contracts/check-in";
import {
  CHECK_IN_DEFAULTS,
  autoConfirmTarget,
  checkInDisplayName,
  checkInIsNearby,
  checkInWindowState,
  orderBlockers,
  rankMatches,
} from "./model";

const at = new Date("2026-12-10T16:30:00.000Z");
const minutes = (n: number) => new Date(at.getTime() + n * 60_000);
let sequence = 0;

function match(
  overrides: Partial<CheckInMatch> & { starts?: number; length?: number } = {},
): CheckInMatch {
  sequence += 1;
  const { starts = 30, length = 60, ...rest } = overrides;
  return {
    target: {
      kind: "catalog-session",
      id: `00000000-0000-4000-8000-${String(sequence).padStart(12, "0")}`,
    },
    label: "session",
    title: `Thing ${sequence}`,
    startsAt: minutes(starts).toISOString(),
    endsAt: minutes(starts + length).toISOString(),
    role: "player",
    booked: true,
    state: "ready",
    blockers: [],
    ...rest,
  };
}

describe("the check-in window", () => {
  const window = (starts: number, settings = CHECK_IN_DEFAULTS) =>
    checkInWindowState({
      startsAt: minutes(starts),
      endsAt: minutes(starts + 60),
      at,
      settings,
    });

  it("opens 60 minutes before the start and closes at the end by default", () => {
    expect(window(61)).toBe("too-early");
    expect(window(60)).toBe("open");
    expect(window(0)).toBe("open");
    expect(window(-60)).toBe("open");
    expect(window(-61)).toBe("too-late");
  });

  it("follows the club's own window", () => {
    const club = {
      ...CHECK_IN_DEFAULTS,
      opensMinutesBefore: 15,
      closesMinutesAfterEnd: 30,
    };
    expect(window(16, club)).toBe("too-early");
    expect(window(15, club)).toBe("open");
    expect(window(-90, club)).toBe("open");
    expect(window(-91, club)).toBe("too-late");
  });

  it("lists what is near in time and nothing else", () => {
    const near = (starts: number) =>
      checkInIsNearby({
        startsAt: minutes(starts),
        endsAt: minutes(starts + 60),
        at,
      });
    expect(near(6 * 60)).toBe(true);
    expect(near(6 * 60 + 1)).toBe(false);
    expect(near(-180)).toBe(true);
    expect(near(-181)).toBe(false);
  });
});

describe("ranking", () => {
  it("puts ready before blocked before already checked in", () => {
    const done = match({ state: "checked-in", starts: 0 });
    const blocked = match({
      state: "blocked",
      starts: 5,
      blockers: [{ code: "payment-owed", message: "Payment owed." }],
    });
    const ready = match({ starts: 55 });
    expect(rankMatches([done, blocked, ready], { at })).toEqual([
      ready,
      blocked,
      done,
    ]);
  });

  it("puts only-the-clock ahead of a real blocker", () => {
    const owes = match({
      state: "blocked",
      starts: 5,
      blockers: [{ code: "payment-owed", message: "Payment owed." }],
    });
    const early = match({
      state: "blocked",
      starts: 120,
      blockers: [{ code: "too-early", message: "Not open yet." }],
    });
    expect(rankMatches([owes, early], { at })[0]).toBe(early);
  });

  it("prefers this desk's place, then the nearest start", () => {
    const here = "10000000-0000-4000-8000-000000000001";
    const there = "10000000-0000-4000-8000-000000000002";
    const soonElsewhere = match({ starts: 5, placeId: there });
    const laterHere = match({ starts: 40, placeId: here });
    const soonNoPlace = match({ starts: 10 });
    expect(
      rankMatches([soonElsewhere, laterHere, soonNoPlace], {
        at,
        placeId: here,
      }),
    ).toEqual([soonNoPlace, laterHere, soonElsewhere]);
    expect(
      rankMatches([laterHere, soonElsewhere, soonNoPlace], { at }),
    ).toEqual([soonElsewhere, soonNoPlace, laterHere]);
  });

  it("counts something under way as now", () => {
    const underWay = match({ starts: -40, length: 90 });
    const soon = match({ starts: 10 });
    expect(rankMatches([soon, underWay], { at })[0]).toBe(underWay);
  });

  it("breaks a tie: a coach's arrival, a booking, then walking in", () => {
    const entry = match({
      target: {
        kind: "member-entry",
        id: "00000000-0000-4000-8000-00000000aaaa",
      },
      booked: false,
    });
    const booking = match();
    const arrival = match({
      target: {
        kind: "staff-arrival",
        id: "00000000-0000-4000-8000-00000000bbbb",
      },
      role: "coach",
    });
    expect(rankMatches([entry, booking, arrival], { at })).toEqual([
      arrival,
      booking,
      entry,
    ]);
  });

  it("orders blockers by what the desk sorts out first", () => {
    expect(
      orderBlockers([
        { code: "too-early", message: "" },
        { code: "waiver-unsigned", message: "" },
        { code: "payment-owed", message: "" },
      ]).map((blocker) => blocker.code),
    ).toEqual(["payment-owed", "waiver-unsigned", "too-early"]);
  });
});

describe("auto-confirm", () => {
  const on = { autoConfirm: true };
  const blocked = match({
    state: "blocked",
    blockers: [{ code: "too-early", message: "" }],
  });

  it("is off unless the club turned it on", () => {
    expect(
      autoConfirmTarget([match()], { autoConfirm: false }),
    ).toBeUndefined();
  });

  it("needs exactly one ready match", () => {
    const one = match();
    expect(autoConfirmTarget([one], on)).toBe(one);
    expect(autoConfirmTarget([one, blocked], on)).toBe(one);
    expect(autoConfirmTarget([one, match()], on)).toBeUndefined();
    expect(autoConfirmTarget([blocked], on)).toBeUndefined();
    expect(autoConfirmTarget([], on)).toBeUndefined();
  });
});

describe("naming", () => {
  it("shows a junior as first name and last initial", () => {
    expect(
      checkInDisplayName({ displayName: "Mia Lewis", isMinor: true }),
    ).toBe("Mia L.");
    expect(
      checkInDisplayName({
        displayName: "Mia",
        givenName: "Mia",
        familyName: "de la Cruz",
        isMinor: true,
      }),
    ).toBe("Mia D.");
    expect(checkInDisplayName({ displayName: "Mia", isMinor: true })).toBe(
      "Mia",
    );
  });

  it("shows an adult as the club knows them", () => {
    expect(
      checkInDisplayName({ displayName: "Dana Park", isMinor: false }),
    ).toBe("Dana Park");
  });
});
