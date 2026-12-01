/**
 * Health says the same thing on the web as in the Player app. Until the
 * model moves to a shared package, this test imports the Player app's own
 * pure module (and its sample data) and fails when either side changes a
 * word or a rule.
 */
import { describe, expect, it } from "vitest";
import * as app from "../../../../player/src/features/health/health-model";
import { previewHealth } from "../../../../player/src/features/health/preview-health";
import * as web from "./health-model";

const ZONE = "America/Los_Angeles";
/** Monday 30 November 2026, 9:00 AM in Los Angeles. */
const NOW = Date.parse("2026-11-30T17:00:00Z");
const TODAY = "2026-11-30";

const VARIANTS = [
  "fresh",
  "not-connected",
  "declined",
  "learning",
  "no-data",
  "checked-in",
] as const;

describe("the Health words match the Player app", () => {
  it("keeps the same tables", () => {
    expect(web.READINESS_WORDS).toEqual(app.READINESS_WORDS);
    expect(web.CHECK_IN_QUESTIONS).toEqual(app.CHECK_IN_QUESTIONS);
    expect(web.PRACTICE_EFFORTS).toEqual(app.PRACTICE_EFFORTS);
    expect(web.PRACTICE_MINUTES).toEqual(app.PRACTICE_MINUTES);
    expect(web.CATEGORY_COPY).toEqual(app.CATEGORY_COPY);
    expect(web.SCOPE_COPY).toEqual(app.SCOPE_COPY);
    expect(web.PERIODS).toEqual(app.PERIODS);
  });

  it.each(VARIANTS)("reads the %s sample the same way", (variant) => {
    const { dashboard } = previewHealth(variant, NOW, ZONE);
    const readiness = dashboard.intelligence.readiness;
    const night = dashboard.intelligence.sleep;
    const sentence = {
      readiness,
      sleep: {
        hours: night?.durationHours ?? dashboard.summary.lastSleepHours,
        usualLow: dashboard.intelligence.trends.find(
          (trend) => trend.metric === "sleep-duration",
        )?.typicalLow,
        restless: night?.label === "restless",
      },
      plan: null,
    };
    expect(web.readinessSentence(sentence)).toEqual(
      app.readinessSentence(sentence),
    );
    expect(web.signalCards(dashboard)).toEqual(app.signalCards(dashboard));
    for (const key of ["readiness", "sleep", "recovery", "load"] as const) {
      const mine = web.detailSeries(dashboard, key);
      const theirs = app.detailSeries(dashboard, key);
      expect(mine.map((series) => [series.title, series.meaning])).toEqual(
        theirs.map((series) => [series.title, series.meaning]),
      );
      mine.forEach((series, index) => {
        const other = theirs[index]!;
        for (const days of web.PERIODS) {
          const view = web.periodView(series, days, TODAY);
          expect(view).toEqual(app.periodView(other, days, TODAY));
          expect(web.chartSummary(series, view, days)).toBe(
            app.chartSummary(other, view, days),
          );
          const box = { width: 320, height: 120, inset: 8 };
          const band = { low: series.typicalLow, high: series.typicalHigh };
          expect(web.chartGeometry(view, band, box)).toEqual(
            app.chartGeometry(view, band, box),
          );
        }
      });
    }
    const stage = {
      loading: false,
      hasDashboard: true,
      blocked: false,
      consentPending: false,
      connected: dashboard.connection?.status === "active",
      importing: false,
      recordsKnown: dashboard.connection?.importedSampleCount ?? 0,
      readingCount: dashboard.timeline.length + dashboard.daily.length,
      readinessScore: readiness.score,
      readinessDate: readiness.date,
      today: TODAY,
    };
    expect(web.healthStage(stage)).toBe(app.healthStage(stage));
    const pill = {
      preview: false,
      connected: stage.connected,
      syncing: false,
      paused: dashboard.connection?.status === "paused",
      lastSyncedAt: dashboard.connection?.lastSyncedAt,
      now: NOW,
      timeZone: ZONE,
    };
    expect(web.syncPill(pill)).toEqual(app.syncPill(pill));
    expect(web.todaysCheckIn(dashboard.latestCheckIn, TODAY)).toEqual(
      app.todaysCheckIn(dashboard.latestCheckIn, TODAY),
    );
    if (dashboard.latestCheckIn)
      expect(web.checkInFacts(dashboard.latestCheckIn)).toEqual(
        app.checkInFacts(dashboard.latestCheckIn),
      );
    for (const grant of dashboard.grants)
      expect(web.grantLine(grant)).toBe(app.grantLine(grant));
  });

  it("sends a check-in the same way", () => {
    const drafts = [
      {},
      { perceivedRecovery: 4, energy: 3, stress: 2, soreness: 1 },
      {
        perceivedRecovery: 4,
        energy: 3,
        stress: 2,
        soreness: 1,
        practiceRpe: 6,
        note: "  Travel day  ",
      },
      {
        perceivedRecovery: 5,
        energy: 5,
        stress: 1,
        soreness: 1,
        practiceRpe: 9,
        practiceMinutes: 105,
      },
    ];
    for (const draft of drafts) {
      expect(web.checkInRemaining(draft)).toBe(app.checkInRemaining(draft));
      expect(web.checkInInput(draft, TODAY)).toEqual(
        app.checkInInput(draft, TODAY),
      );
    }
  });

  it("describes a grant the same way", () => {
    const grant = {
      categories: ["activity", "heart"] as const,
      scopes: ["video-overlay", "summary"] as const,
      expiresAt: "2026-12-30T17:00:00.000Z",
    };
    expect(web.grantLine(grant)).toBe(app.grantLine(grant));
    expect(web.grantLine({ ...grant, approvalStatus: "pending" })).toBe(
      app.grantLine({ ...grant, approvalStatus: "pending" }),
    );
    expect(web.categoryWords(grant.categories)).toBe("Heart and Activity");
  });
});
