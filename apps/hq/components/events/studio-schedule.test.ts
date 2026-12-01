import { describe, expect, it } from "vitest";
import { newDraft, type StudioDraft } from "./studio-model";
import {
  courtsInPlay,
  dailyHours,
  playWindows,
  schedulePreview,
  withDailyHours,
} from "./studio-schedule";

const courts = Array.from({ length: 8 }, (_, index) => ({
  id: `court-${index + 1}`,
  name: `Court ${index + 1}`,
}));
const venues = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Harbor Beach",
    timezone: "America/Los_Angeles",
    courts,
  },
];

function draft(change: Partial<StudioDraft> = {}, courtCount = 4): StudioDraft {
  const base = newDraft({
    prefill: {},
    venues,
    timeZone: "America/Los_Angeles",
    nowMs: Date.UTC(2026, 10, 28, 18),
  });
  return {
    ...base,
    startsAt: "2026-12-12T09:00",
    endsAt: "2026-12-12T17:00",
    location: {
      ...base.location,
      courtIds: courts.slice(0, courtCount).map((court) => court.id),
    },
    divisions: base.divisions.map((division) => ({
      ...division,
      format: "single-elimination" as const,
    })),
    ...change,
  };
}

describe("dates and daily hours", () => {
  it("reads and writes the draft's two wall times, nothing else", () => {
    const hours = dailyHours({
      startsAt: "2026-12-12T09:00",
      endsAt: "2026-12-13T17:30",
    });
    expect(hours).toEqual({
      firstDay: "2026-12-12",
      lastDay: "2026-12-13",
      from: "09:00",
      to: "17:30",
    });
    expect(withDailyHours(hours)).toEqual({
      startsAt: "2026-12-12T09:00",
      endsAt: "2026-12-13T17:30",
    });
    expect(withDailyHours({ ...hours, from: "" }).startsAt).toBe("");
  });

  it("plays the same hours each day of a two-day event", () => {
    const windows = playWindows({
      startsAt: "2026-12-12T09:00",
      endsAt: "2026-12-13T17:00",
    });
    expect(windows).toHaveLength(2);
    expect(windows.map((window) => window.endsAt - window.startsAt)).toEqual([
      8 * 3_600_000,
      8 * 3_600_000,
    ]);
    expect(playWindows({ startsAt: "", endsAt: "2026-12-13T17:00" })).toEqual(
      [],
    );
    expect(
      playWindows({ startsAt: "2026-12-12T09:00", endsAt: "2026-12-12T08:00" }),
    ).toEqual([]);
  });
});

describe("the schedule preview", () => {
  it("places a full field on the chosen courts and says when it ends", () => {
    // 16 teams: 4 pools of 4 (24 matches) and an 8-team bracket (7).
    const preview = schedulePreview({
      draft: draft(),
      venues,
      matchMinutes: 40,
      restMinutes: 10,
    });
    expect(preview.state).toBe("ok");
    if (preview.state !== "ok") return;
    expect(preview.total).toBe(31);
    expect(preview.fits).toBe(true);
    expect(preview.words).toBe("All 31 matches fit on 4 courts.");
    expect(preview.firstServe).toBe("9:00 AM");
    expect(preview.finish).toMatch(/PM$/);
    expect(preview.courts).toHaveLength(4);
    expect(
      preview.courts.reduce((total, court) => total + court.matches, 0),
    ).toBe(31);
    expect(preview.courts[0]!.lastEnds).toBeTruthy();
  });

  it("says what does not fit on too few courts, and how many courts would", () => {
    const preview = schedulePreview({
      draft: draft({}, 1),
      venues,
      matchMinutes: 40,
      restMinutes: 10,
    });
    expect(preview.state).toBe("ok");
    if (preview.state !== "ok") return;
    expect(preview.fits).toBe(false);
    expect(preview.placed).toBeLessThan(preview.total);
    // 8 hours on one court holds at most 12 matches of 40 minutes.
    expect(preview.placed).toBeLessThanOrEqual(12);
    expect(preview.courtsNeeded).toBeGreaterThan(1);
    expect(preview.words).toBe(
      `${31 - preview.placed} of 31 matches do not fit before 5:00 PM on 1 court. ${preview.courtsNeeded} courts would fit them all.`,
    );
    // The courts it names really do fit them.
    const enough = schedulePreview({
      draft: draft({}, preview.courtsNeeded),
      venues,
      matchMinutes: 40,
      restMinutes: 10,
    });
    expect(enough.state === "ok" && enough.fits).toBe(true);
    const oneFewer = schedulePreview({
      draft: draft({}, preview.courtsNeeded! - 1),
      venues,
      matchMinutes: 40,
      restMinutes: 10,
    });
    expect(oneFewer.state === "ok" && oneFewer.fits).toBe(false);
  });

  it("says so when no number of courts fits the hours", () => {
    const preview = schedulePreview({
      draft: draft({ endsAt: "2026-12-12T10:00" }, 2),
      venues,
      matchMinutes: 40,
      restMinutes: 10,
    });
    expect(preview.state === "ok" && preview.fits).toBe(false);
    if (preview.state !== "ok") return;
    expect(preview.courtsNeeded).toBeUndefined();
    expect(preview.words).toContain("More courts alone won't fit them");
  });

  it("uses a second day's hours", () => {
    const preview = schedulePreview({
      draft: draft({ endsAt: "2026-12-13T17:00" }, 1),
      venues,
      matchMinutes: 40,
      restMinutes: 10,
    });
    const oneDay = schedulePreview({
      draft: draft({}, 1),
      venues,
      matchMinutes: 40,
      restMinutes: 10,
    });
    expect(preview.state === "ok" && preview.days).toBe(2);
    expect(
      preview.state === "ok" &&
        oneDay.state === "ok" &&
        preview.placed > oneDay.placed,
    ).toBe(true);
    // The finish names the day when there is more than one.
    expect(preview.state === "ok" && preview.finish).toMatch(/^Sun /);
  });

  it("needs courts and hours, and leaves leagues to their nights", () => {
    expect(schedulePreview({ draft: draft({}, 0), venues }).state).toBe(
      "no-courts",
    );
    expect(
      schedulePreview({ draft: draft({ endsAt: "" }), venues }).state,
    ).toBe("no-hours");
    expect(
      schedulePreview({ draft: draft({ kind: "league" }), venues }).state,
    ).toBe("league");
    expect(
      schedulePreview({ draft: draft({ divisions: [] }), venues }).state,
    ).toBe("no-matches");
  });

  it("counts courts named by hand at an address", () => {
    const base = draft();
    const named = {
      ...base,
      location: {
        ...base.location,
        mode: "address" as const,
        courtNames: "North, South , ",
      },
    };
    expect(courtsInPlay(named, venues).map((court) => court.name)).toEqual([
      "North",
      "South",
    ]);
    const preview = schedulePreview({ draft: named, venues });
    expect(preview.state === "ok" && preview.courts).toHaveLength(2);
  });

  it("does not try to place a field too large to preview", () => {
    const base = draft();
    const huge = {
      ...base,
      divisions: Array.from({ length: 6 }, (_, index) => ({
        ...base.divisions[0]!,
        key: `d${index}`,
        maximumTeams: 64,
        format: "double-elimination-true" as const,
        poolPlay: { ...base.divisions[0]!.poolPlay, enabled: false },
      })),
    };
    const preview = schedulePreview({ draft: huge, venues });
    expect(preview.state).toBe("too-large");
    expect(preview.words).toContain("About 756 matches");
  });
});
