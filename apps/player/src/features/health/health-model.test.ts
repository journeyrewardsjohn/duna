import { describe, expect, it } from "vitest";
import {
  against,
  categoriesAllowed,
  chartGeometry,
  chartSummary,
  checkInFacts,
  checkInInput,
  checkInRemaining,
  dayIn,
  detailSeries,
  draftFrom,
  grantLine,
  healthStage,
  historyLine,
  hoursText,
  importCopy,
  importStep,
  juniorStatus,
  listWords,
  periodView,
  readinessSentence,
  readingValue,
  ringLabel,
  scopesFor,
  shareReady,
  sharingRequests,
  signalCards,
  syncPill,
  todaysCheckIn,
  todaysPlan,
  updatedWhen,
  type StageInput,
} from "./health-model";
import { previewHealth, previewPlan, previewVariant } from "./preview-health";

const ZONE = "America/Los_Angeles";
/** Monday 30 November 2026, 9:00 AM in Los Angeles. */
const NOW = Date.parse("2026-11-30T17:00:00Z");
const TODAY = "2026-11-30";

const stage = (input: Partial<StageInput>) =>
  healthStage({
    loading: false,
    hasDashboard: true,
    blocked: false,
    consentPending: false,
    connected: true,
    importing: false,
    recordsKnown: 1_000,
    readingCount: 20,
    readinessScore: 8.4,
    readinessDate: TODAY,
    today: TODAY,
    ...input,
  });

describe("which state the top of Health shows", () => {
  it("is ready when today's number exists", () => {
    expect(stage({})).toBe("ready");
  });

  it("puts policy first, then loading, then consent", () => {
    expect(stage({ blocked: true, loading: true })).toBe("unavailable");
    expect(stage({ loading: true, hasDashboard: false })).toBe("loading");
    expect(stage({ consentPending: true, connected: false })).toBe("consent");
  });

  it("keeps the last answer on screen while it refreshes", () => {
    expect(stage({ loading: true })).toBe("ready");
  });

  it("offers the connection when there is none", () => {
    expect(stage({ connected: false })).toBe("not-connected");
  });

  it("shows the import while Apple's sheet and the first pages run", () => {
    expect(stage({ connected: false, importing: true })).toBe("importing");
    expect(
      stage({
        importing: true,
        recordsKnown: 0,
        readingCount: 0,
        readinessScore: undefined,
      }),
    ).toBe("importing");
    expect(stage({ importing: true, readinessScore: undefined })).toBe(
      "importing",
    );
  });

  it("does not replace a number that exists with a later sync", () => {
    expect(stage({ importing: true })).toBe("ready");
  });

  it("says access may be off when nothing ever came through", () => {
    expect(
      stage({ recordsKnown: 0, readingCount: 0, readinessScore: undefined }),
    ).toBe("permission-declined");
  });

  it("is learning when readings exist but no number does", () => {
    expect(stage({ readinessScore: undefined })).toBe("learning");
    expect(
      stage({ readinessScore: undefined, readingCount: 0, recordsKnown: 400 }),
    ).toBe("learning");
  });

  it("marks a number from an earlier day", () => {
    expect(stage({ readinessDate: "2026-11-29" })).toBe("no-data-today");
  });

  it("matches the sample state each preview variant is for", () => {
    const expected = {
      fresh: "ready",
      "not-connected": "not-connected",
      declined: "permission-declined",
      importing: "importing",
      learning: "learning",
      "no-data": "no-data-today",
      paused: "ready",
      request: "ready",
      consent: "consent",
      "checked-in": "ready",
    } as const;
    for (const [variant, want] of Object.entries(expected)) {
      const sample = previewHealth(previewVariant(variant), NOW, ZONE);
      const policy = sample.eligibility;
      const dashboard = sample.dashboard;
      expect(
        healthStage({
          loading: false,
          hasDashboard: true,
          blocked: false,
          consentPending: Boolean(
            policy?.consent.required &&
            !(policy.consent.teenOptedIn && policy.consent.guardianApproved),
          ),
          connected: dashboard.connection?.status === "active",
          importing: Boolean(sample.importStatus),
          recordsKnown: sample.records,
          readingCount: dashboard.timeline.length + dashboard.daily.length,
          readinessScore: dashboard.intelligence.readiness.score,
          readinessDate: dashboard.intelligence.readiness.date,
          today: dayIn(NOW, ZONE),
        }),
        variant,
      ).toBe(want);
    }
    expect(previewVariant("nonsense")).toBe("fresh");
    expect(previewHealth("paused", NOW, ZONE).paused).toBeTruthy();
    expect(
      sharingRequests(previewHealth("request", NOW, ZONE).guardianOverview),
    ).toHaveLength(1);
  });
});

describe("the sync pill", () => {
  const base = {
    preview: false,
    connected: true,
    syncing: false,
    paused: false,
    now: NOW,
    timeZone: ZONE,
  };

  it("says when it was updated", () => {
    expect(syncPill({ ...base, lastSyncedAt: "2026-11-30T16:02:00Z" })).toEqual(
      { state: "updated", text: "Updated 8:02 AM" },
    );
    expect(updatedWhen("2026-11-30T05:14:00Z", NOW, ZONE)).toBe(
      "yesterday, 9:14 PM",
    );
    expect(updatedWhen("2026-11-27T20:00:00Z", NOW, ZONE)).toBe("Nov 27");
  });

  it("says syncing before paused, and paused before the time", () => {
    expect(syncPill({ ...base, syncing: true, paused: true }).state).toBe(
      "syncing",
    );
    expect(
      syncPill({ ...base, paused: true, lastSyncedAt: "2026-11-30T16:02:00Z" }),
    ).toEqual({ state: "paused", text: "Sync paused" });
  });

  it("covers not connected, the first sync and sample data", () => {
    expect(syncPill({ ...base, connected: false }).text).toBe("Not connected");
    expect(syncPill(base).text).toBe("Waiting for the first sync");
    expect(syncPill({ ...base, preview: true }).text).toBe("Sample data");
  });
});

describe("today's plan", () => {
  const booking = (
    id: string,
    startsAt: string,
    extra: Partial<Parameters<typeof todaysPlan>[0][number]> = {},
  ) => ({
    id,
    title: "Sunset doubles",
    kind: "open-play",
    startsAt,
    endsAt: new Date(Date.parse(startsAt) + 90 * 60_000).toISOString(),
    status: "confirmed",
    ...extra,
  });

  it("names the earliest booking still ahead today, in the venue's time", () => {
    const plan = todaysPlan(
      [
        booking("late", "2026-12-01T04:30:00Z"),
        booking("six", "2026-12-01T02:00:00Z"),
        booking("tomorrow", "2026-12-02T02:00:00Z"),
      ],
      NOW,
      ZONE,
    );
    expect(plan).toMatchObject({
      id: "six",
      time: "6:00 PM",
      noun: "session",
      phrase: "Before your 6:00 PM session",
      underWay: false,
    });
  });

  it("uses the kind's own word", () => {
    expect(
      todaysPlan(
        [booking("a", "2026-12-01T02:00:00Z", { kind: "clinic" })],
        NOW,
        ZONE,
      )?.phrase,
    ).toBe("Before your 6:00 PM clinic");
    expect(
      todaysPlan(
        [booking("a", "2026-12-01T02:00:00Z", { kind: "league" })],
        NOW,
        ZONE,
      )?.noun,
    ).toBe("league match");
  });

  it("ignores finished bookings, other days and waitlisted places", () => {
    expect(
      todaysPlan(
        [
          booking("done", "2026-11-30T14:00:00Z"),
          booking("wait", "2026-12-01T02:00:00Z", { status: "waitlisted" }),
          booking("tomorrow", "2026-12-02T02:00:00Z"),
        ],
        NOW,
        ZONE,
      ),
    ).toBeNull();
  });

  it("says a booking is under way", () => {
    expect(
      todaysPlan([booking("now", "2026-11-30T16:30:00Z")], NOW, ZONE),
    ).toMatchObject({
      underWay: true,
      phrase: "Your 8:30 AM session is under way",
    });
  });

  it("gives the sample player a plan later the same day, or none", () => {
    const morning = new Date(2026, 10, 30, 9, 0).getTime();
    expect(previewPlan(morning)).toHaveLength(1);
    expect(previewPlan(new Date(2026, 10, 30, 23, 0).getTime())).toEqual([]);
  });
});

describe("the one sentence", () => {
  const factor = (
    id: Parameters<
      typeof readinessSentence
    >[0]["readiness"]["factors"][number]["id"],
    status: "supporting" | "typical" | "watch" | "insufficient",
  ) => ({
    id,
    status,
    label: id,
    weight: 0.2,
    summary: "",
    referenceIds: [],
  });

  it("puts what holds you back first, two causes at most", () => {
    expect(
      readinessSentence({
        readiness: {
          label: "recovery-favored",
          factors: [
            factor("hrv-balance", "watch"),
            factor("resting-heart-rate", "watch"),
            factor("sleep-quality", "watch"),
            factor("strain-balance", "supporting"),
          ],
        },
        sleep: { hours: 5.9, usualLow: 6.8 },
      }).text,
    ).toBe("Slept short, heart rate up. Keep today's session light.");
  });

  it("tells a short night from a restless one", () => {
    const readiness = {
      label: "building" as const,
      factors: [factor("sleep-quality", "watch")],
    };
    expect(
      readinessSentence({ readiness, sleep: { hours: 7.4, usualLow: 6.8 } })
        .cause,
    ).toBe("Sleep off your usual.");
    expect(
      readinessSentence({
        readiness,
        sleep: { hours: 7.4, usualLow: 6.8, restless: true },
      }).cause,
    ).toBe("A restless night.");
  });

  it("says what is helping when nothing holds you back", () => {
    expect(
      readinessSentence({
        readiness: {
          label: "primed",
          factors: [
            factor("hrv-balance", "supporting"),
            factor("sleep-quality", "supporting"),
            factor("self-report", "supporting"),
          ],
        },
      }).text,
    ).toBe("Slept well, HRV up. A good day to push.");
  });

  it("names today's booking in the advice", () => {
    const readiness = {
      label: "recovery-favored" as const,
      factors: [factor("resting-heart-rate", "watch")],
    };
    const plan = { time: "6:00 PM", noun: "session", underWay: false };
    expect(readinessSentence({ readiness, plan }).text).toBe(
      "Heart rate up. Keep your 6:00 PM session light.",
    );
    expect(
      readinessSentence({ readiness, plan: { ...plan, underWay: true } })
        .advice,
    ).toBe("Keep today's session light.");
    expect(
      readinessSentence({
        readiness: { label: "primed", factors: [] },
        plan,
      }).advice,
    ).toBe("A good day to push in your 6:00 PM session.");
    expect(
      readinessSentence({
        readiness: { label: "balanced", factors: [] },
        plan,
      }).advice,
    ).toBe("Go into your 6:00 PM session as planned.");
    expect(
      readinessSentence({
        readiness: { label: "building", factors: [] },
      }).advice,
    ).toBe("Ease in and see how the warm-up feels.");
  });

  it("is plain when everything is usual or there is little to go on", () => {
    expect(
      readinessSentence({
        readiness: {
          label: "balanced",
          factors: [factor("sleep-quality", "typical")],
        },
      }).text,
    ).toBe("Everything is in your usual range. Train as planned.");
    expect(
      readinessSentence({
        readiness: {
          label: "balanced",
          factors: [factor("sleep-quality", "insufficient")],
        },
      }).cause,
    ).toBe("Not much to go on yet.");
    expect(
      readinessSentence({ readiness: { label: "limited-data", factors: [] } })
        .text,
    ).toBe(
      "Duna is still learning your usual range. Check in below to add how you feel.",
    );
  });

  it("never gives medical advice or names a condition", () => {
    const labels = [
      "primed",
      "balanced",
      "building",
      "recovery-favored",
      "limited-data",
    ] as const;
    const statuses = [
      "supporting",
      "typical",
      "watch",
      "insufficient",
    ] as const;
    const ids = [
      "sleep-quality",
      "resting-heart-rate",
      "hrv-balance",
      "strain-balance",
      "self-report",
    ] as const;
    for (const label of labels)
      for (const status of statuses) {
        const { text } = readinessSentence({
          readiness: { label, factors: ids.map((id) => factor(id, status)) },
          sleep: { hours: 5, usualLow: 6, restless: true },
        });
        expect(text).not.toMatch(
          /\b(ill|illness|sick|injur\w*|diagnos\w*|doctor|disease|risk|overtrain\w*|must|unsafe)\b|should rest/i,
        );
      }
  });

  it("reads the ring aloud with its day", () => {
    expect(
      ringLabel({ score: 8.4, label: "primed", sentence: "Slept well." }),
    ).toBe("Readiness 8.4 out of 10 today: Primed. Slept well.");
    expect(
      ringLabel({
        score: 5.6,
        label: "recovery-favored",
        sentence: "Slept short.",
        asOf: "2026-11-28",
      }),
    ).toBe(
      "Readiness 5.6 out of 10, from Sat, Nov 28: Recovery day. Slept short.",
    );
    expect(
      ringLabel({ label: "limited-data", sentence: "Still learning." }),
    ).toBe("Readiness: no number yet. Still learning.");
  });
});

describe("the three cards, against the player's own usual", () => {
  it("compares with the band, or with 5% of the average", () => {
    expect(against(5.9, { low: 6.8, high: 7.9 })).toBe("below");
    expect(against(8.2, { low: 6.8, high: 7.9 })).toBe("above");
    expect(against(7, { low: 6.8, high: 7.9 })).toBe("within");
    expect(against(60, { average: 56 })).toBe("above");
    expect(against(56.5, { average: 56 })).toBe("within");
    expect(against(undefined, { average: 56 })).toBe("unknown");
    expect(against(56, {})).toBe("unknown");
  });

  it("reads a good day", () => {
    const [sleep, recovery, load] = signalCards(
      previewHealth("fresh", NOW, ZONE).dashboard,
    );
    expect(sleep).toMatchObject({
      key: "sleep",
      values: [{ text: "7 h 42 min", caption: "asleep last night" }],
      reading: "In your usual range, and settled.",
    });
    expect(sleep!.trend.against).toBe("within");
    expect(sleep!.trend.text).toMatch(/your usual$/);
    expect(recovery!.values.map((value) => value.text)).toEqual([
      "54 bpm",
      "58 ms",
    ]);
    expect(recovery!.reading).toBe("HRV is above your usual.");
    expect(load!.values[0]).toEqual({
      text: "4,182 kcal",
      caption: "active energy, 7 days",
    });
    expect(load!.trend.text).toBe(
      "Last three days 6% above your four-week average",
    );
    expect(load!.reading).toBe("Close to your usual load.");
    expect(sleep!.spark).toHaveLength(7);
    for (const card of [sleep!, recovery!, load!])
      expect(card.label).toContain(card.reading);
  });

  it("reads a short night with heart rate up", () => {
    const [sleep, recovery] = signalCards(
      previewHealth("no-data", NOW, ZONE).dashboard,
    );
    expect(sleep!.values[0]!.text).toBe("5 h 54 min");
    expect(sleep!.trend.against).toBe("below");
    expect(sleep!.reading).toBe("A shorter night than your usual.");
    expect(recovery!.reading).toBe(
      "Heart rate is up and HRV is down. Both lean toward an easier day.",
    );
    expect(recovery!.trend.against).toBe("below");
  });

  it("says so when there is nothing to compare or read", () => {
    const [sleep, recovery, load] = signalCards(
      previewHealth("not-connected", NOW, ZONE).dashboard,
    );
    expect(sleep!.values[0]!.text).toBe("No reading");
    expect(sleep!.reading).toBe("No sleep recorded for last night.");
    expect(recovery!.reading).toBe("No heart readings yet today.");
    expect(load!.reading).toBe("A few more workouts and Duna can compare.");
    expect(load!.trend.against).toBe("unknown");
  });

  it("falls back to earlier days when the server sends no band", () => {
    const sample = previewHealth("fresh", NOW, ZONE).dashboard;
    const [sleep] = signalCards({
      ...sample,
      intelligence: { ...sample.intelligence, trends: [] },
    });
    expect(sleep!.trend.text).toMatch(/usual/);
    expect(sleep!.spark.length).toBeGreaterThan(1);
  });
});

describe("7, 30 and 90 days", () => {
  const sample = previewHealth("fresh", NOW, ZONE).dashboard;
  const today = dayIn(NOW, ZONE);

  it("lists each detail's charts, only where there is data", () => {
    expect(detailSeries(sample, "sleep").map((item) => item.metric)).toEqual([
      "sleep-duration",
    ]);
    expect(detailSeries(sample, "recovery").map((item) => item.metric)).toEqual(
      ["resting-heart-rate", "hrv-sdnn"],
    );
    expect(detailSeries(sample, "load").map((item) => item.metric)).toEqual([
      "strain",
      "active-energy",
      "steps",
    ]);
    expect(
      detailSeries(sample, "readiness").map((item) => item.metric),
    ).toEqual(["readiness"]);
    expect(
      detailSeries(
        previewHealth("not-connected", NOW, ZONE).dashboard,
        "sleep",
      ),
    ).toEqual([]);
  });

  it("slices the period ending today and summarises it", () => {
    const [series] = detailSeries(sample, "sleep");
    const week = periodView(series!, 7, today);
    const month = periodView(series!, 30, today);
    const quarter = periodView(series!, 90, today);
    expect(week.points).toHaveLength(7);
    expect(month.points).toHaveLength(30);
    expect(quarter.points).toHaveLength(90);
    expect(week.points.at(-1)).toMatchObject({ date: today, value: 7.7 });
    expect(week.lowest!.value).toBeLessThanOrEqual(week.highest!.value);
    expect(week.short).toBe(false);
    const summary = chartSummary(series!, week, 7);
    expect(summary).toMatch(/^Time asleep, last 7 days: 7 days of readings/);
    expect(summary).toContain("your usual range is 6 h 48 min to 7 h 54 min");
    expect(summary).toMatch(/(every day inside it|days? outside it)\.$/);
  });

  it("says when a period has few or no readings", () => {
    const series = {
      title: "Time asleep",
      format: hoursText,
      points: [{ date: "2026-11-29", value: 7 }],
    };
    const view = periodView(series, 30, today);
    expect(view.short).toBe(true);
    expect(chartSummary(series, view, 30)).toBe(
      "Time asleep, last 30 days: 1 day of readings, average 7 h, lowest 7 h on Nov 29, highest 7 h on Nov 29.",
    );
    expect(chartSummary(series, periodView(series, 7, "2026-12-25"), 7)).toBe(
      "Time asleep: no readings in the last 7 days.",
    );
  });

  it("draws the line and the band inside the box", () => {
    const geometry = chartGeometry(
      {
        points: [
          { date: "a", value: 6 },
          { date: "b", value: 8 },
          { date: "c", value: 7 },
        ],
      },
      { low: 6.5, high: 7.5 },
      { width: 300, height: 160, inset: 10 },
    );
    expect(geometry.dots).toHaveLength(3);
    expect(geometry.dots[0]!.x).toBe(10);
    expect(geometry.dots[2]!.x).toBe(290);
    for (const dot of geometry.dots) {
      expect(dot.y).toBeGreaterThanOrEqual(10);
      expect(dot.y).toBeLessThanOrEqual(150);
    }
    expect(geometry.dots[1]!.y).toBeLessThan(geometry.dots[0]!.y);
    expect(geometry.path.startsWith("M 10 ")).toBe(true);
    expect(geometry.band!.height).toBeGreaterThan(2);
    expect(
      chartGeometry({ points: [] }, {}, { width: 1, height: 1, inset: 0 }),
    ).toEqual({ path: "", dots: [] });
  });
});

describe("the check-in", () => {
  it("is ready only after the four taps", () => {
    expect(checkInRemaining({})).toBe(4);
    expect(checkInInput({ energy: 4, stress: 2 }, TODAY)).toBeNull();
    expect(
      checkInInput(
        { perceivedRecovery: 4, energy: 4, stress: 2, soreness: 3 },
        TODAY,
      ),
    ).toEqual({
      date: TODAY,
      perceivedRecovery: 4,
      energy: 4,
      stress: 2,
      soreness: 3,
    });
  });

  it("sends effort and minutes together, and a trimmed note", () => {
    const answers = { perceivedRecovery: 3, energy: 3, stress: 3, soreness: 3 };
    expect(
      checkInInput(
        { ...answers, practiceRpe: 6, note: "  heavy legs " },
        TODAY,
      ),
    ).toMatchObject({
      practiceRpe: 6,
      practiceMinutes: 75,
      note: "heavy legs",
    });
    const none = checkInInput(
      { ...answers, practiceMinutes: 45, note: "   " },
      TODAY,
    )!;
    expect("practiceMinutes" in none).toBe(false);
    expect("note" in none).toBe(false);
  });

  it("knows today's check-in from an earlier one", () => {
    const saved = {
      date: TODAY,
      perceivedRecovery: 4,
      energy: 4,
      stress: 2,
      soreness: 3,
      practiceRpe: 7,
      practiceMinutes: 75,
      updatedAt: "2026-11-30T16:00:00Z",
    };
    expect(todaysCheckIn(saved, TODAY)).toBe(saved);
    expect(todaysCheckIn(saved, "2026-12-01")).toBeUndefined();
    expect(todaysCheckIn(undefined, TODAY)).toBeUndefined();
    expect(draftFrom(saved)).toMatchObject({ energy: 4, practiceRpe: 7 });
    expect(checkInFacts(saved)).toEqual([
      { label: "Recovered", value: "4 of 5" },
      { label: "Energy", value: "4 of 5" },
      { label: "Stress", value: "2 of 5" },
      { label: "Soreness", value: "3 of 5" },
      { label: "Practice", value: "Solid, 75 min" },
    ]);
  });
});

describe("who can see this", () => {
  it("needs someone, something, a view and consent, every time", () => {
    const chosen = {
      candidateId: "coach:1",
      categories: ["heart"] as const,
      scopes: ["summary"] as const,
    };
    expect(shareReady({ ...chosen, consent: false })).toBe(false);
    expect(shareReady({ ...chosen, consent: true })).toBe(true);
    expect(
      shareReady({ ...chosen, candidateId: undefined, consent: true }),
    ).toBe(false);
    expect(shareReady({ ...chosen, categories: [], consent: true })).toBe(
      false,
    );
    expect(
      shareReady({
        candidateId: "coach:1",
        categories: ["recovery"],
        scopes: ["video-overlay"],
        consent: true,
      }),
    ).toBe(false);
  });

  it("drops heart rate on film without Heart", () => {
    expect(scopesFor(["recovery"], ["summary", "video-overlay"])).toEqual([
      "summary",
    ]);
    expect(scopesFor(["heart"], ["summary", "video-overlay"])).toEqual([
      "summary",
      "video-overlay",
    ]);
  });

  it("keeps a junior to the categories policy allows", () => {
    expect(categoriesAllowed(undefined)).toHaveLength(4);
    expect(categoriesAllowed(["activity", "heart"])).toEqual([
      "heart",
      "activity",
    ]);
  });

  it("says what someone sees and until when", () => {
    expect(
      grantLine({
        categories: ["recovery", "heart"],
        scopes: ["timeline", "summary"],
        expiresAt: "2027-02-10T12:00:00Z",
      }),
    ).toBe("Heart and Recovery: Summary and every reading. Until Feb 10.");
    expect(
      grantLine({
        categories: ["heart"],
        scopes: ["summary"],
        expiresAt: "2027-02-10T12:00:00Z",
        approvalStatus: "pending",
      }),
    ).toBe("Heart: Summary. Waiting for your parent or guardian.");
    expect(listWords(["a", "b", "c"])).toBe("a, b and c");
  });

  it("lists the requests waiting for a guardian, and a junior's status", () => {
    const overview = previewHealth("request", NOW, ZONE).guardianOverview!;
    expect(sharingRequests(overview)).toEqual([
      expect.objectContaining({
        minorName: "Nico Rivera",
        audienceLabel: "Coach Lena Ortiz",
        audienceKind: "coach",
        what: "Heart and Activity: summary",
        canApprove: true,
      }),
    ]);
    expect(sharingRequests(undefined)).toEqual([]);
    const minor = overview.minors[0]!;
    expect(juniorStatus(minor)).toMatch(/^Connected\. Last sync /);
    expect(
      juniorStatus({
        ...minor,
        connection: undefined,
        consent: { ...minor.consent, guardianApproved: false },
      }),
    ).toBe("Asked to turn on Duna Health.");
    expect(
      juniorStatus({
        ...minor,
        eligible: { allowed: false, message: "Not available in your region." },
      }),
    ).toBe("Not available in your region.");
  });
});

describe("import and readings", () => {
  it("has words for every phase, with counts of records only", () => {
    const base = { imported: 0, deleted: 0, recordsFound: 0 };
    expect(importCopy({ ...base, phase: "permission" }).title).toBe(
      "Choose what Duna may read",
    );
    expect(importCopy({ ...base, phase: "reading" }).count).toBe(
      "Looking through the categories you chose",
    );
    expect(
      importCopy({ ...base, phase: "reading", recordsFound: 800, pages: 1 })
        .count,
    ).toBe("800 records so far, page 2");
    expect(
      importCopy({
        ...base,
        phase: "protecting",
        imported: 1_200,
        totalRecordsProcessed: 2_800,
      }).count,
    ).toBe("2,800 records so far");
    expect(
      importCopy({ ...base, phase: "complete", imported: 9, complete: false })
        .body,
    ).toMatch(/Older history will carry on/);
    expect(importCopy({ ...base, phase: "complete" }).title).toBe(
      "Apple Health is connected",
    );
    expect(
      ["permission", "reading", "protecting", "processing", "complete"].map(
        (phase) => importStep(phase as "reading"),
      ),
    ).toEqual([1, 1, 2, 3, 3]);
  });

  it("says where the history import stands", () => {
    expect(
      historyLine({
        complete: true,
        records: 48_216,
        stored: true,
        remaining: 0,
        earliest: "Oct 2025",
      }),
    ).toEqual({
      title: "History up to date: 48,216 records stored",
      body: "Duna has reached the end of the history you chose, back to Oct 2025. New records arrive as they are written.",
    });
    expect(
      historyLine({
        complete: false,
        records: 2_800,
        stored: false,
        remaining: 3,
      }).body,
    ).toBe(
      "Older history carries on while Duna is open and whenever you return. 3 data types are still filling in.",
    );
  });

  it("puts a reading's value in words", () => {
    const at = {
      startedAt: "2026-11-30T06:00:00Z",
      endedAt: "2026-11-30T13:42:00Z",
    };
    expect(readingValue({ ...at, metric: "sleep", kind: "category" })).toBe(
      "7 h 42 min",
    );
    expect(
      readingValue({
        ...at,
        metric: "heart-rate",
        kind: "quantity",
        value: 54.4,
        unit: "count/min",
      }),
    ).toBe("54 bpm");
    expect(
      readingValue({
        ...at,
        metric: "weight",
        kind: "quantity",
        value: 66.42,
        unit: "kg",
      }),
    ).toBe("66.4 kg");
    expect(
      readingValue({
        ...at,
        metric: "workout",
        kind: "workout",
        workout: { durationSeconds: 3_600 },
      }),
    ).toBe("60 min");
    expect(hoursText(0.5)).toBe("30 min");
    expect(hoursText(8)).toBe("8 h");
  });
});
