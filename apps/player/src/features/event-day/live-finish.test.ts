/**
 * LIVE-FINISH on the Player: the day before the event is live (a published
 * schedule), the states a row and the answer carry (delayed, forfeit, a bye,
 * corrected, waiting to be confirmed, courts hidden), and where the
 * "schedule published" notice opens.
 */
import { describe, expect, it } from "vitest";
import {
  answerLabel,
  beforeLive,
  dayAnswer,
  dayRows,
  delayText,
  eventDayView,
  publishedText,
  voiceOf,
} from "./day-model";
import { isLiveNoticeLink, liveNoticeLink } from "./notice-link";
import { previewLiveDay, withoutCourts } from "./preview-event-day";

const NOW = Date.parse("2026-11-30T18:32:00.000Z");
const you = voiceOf("Mara Lewis", true);
const CLOCK = /\d{1,2}:\d{2} [AP]M/;

describe("the day before the event is live (schedule published)", () => {
  const { day, snapshot } = previewLiveDay("published", NOW);
  const view = eventDayView({ day, snapshot, self: true })!;

  it("has matches with courts and times while the phase is still upcoming", () => {
    expect(day.event.phase).toBe("upcoming");
    expect(beforeLive(day.event)).toBe(true);
    expect(day.entries[0]!.matches.length).toBeGreaterThan(0);
    for (const match of day.entries[0]!.matches) {
      expect(match.state).toBe("ready");
      expect(match.court).toBeDefined();
      expect(match.scheduledAt).toBeDefined();
      expect(match.score).toBeUndefined();
    }
  });

  it('leads with the first court and time as "Your first match"', () => {
    expect(view.label).toBe("Your first match");
    expect(view.answer).toMatchObject({
      kind: "court",
      courtName: "Court 5",
      opponent: "Ortega / Lim",
      state: "next",
    });
    expect(view.answer.kind === "court" && view.answer.time).toMatch(CLOCK);
    expect(view.nextMatch?.id).toBe(day.entries[0]!.matches[0]!.id);
  });

  it("says when the schedule was published and that courts can still change", () => {
    expect(view.published).toMatch(
      /^Schedule published \d{1,2}:\d{2} [AP]M\. Courts can still change\.$/,
    );
  });

  it("shows no live chrome: not live, nothing in play, no countdown of matches", () => {
    expect(view.before).toBe(true);
    expect(view.live).toBe(false);
    expect(view.up).toBeNull();
    expect(view.courts?.live).toEqual([]);
    expect(view.rows.map((row) => row.status.text)).toEqual([
      "First match",
      "Later",
      "Later",
    ]);
    expect(view.rows.every((row) => row.status.tone === "neutral")).toBe(true);
    // What the format fixes next starts with the first result.
    expect(view.entries[0]!.next).toBeNull();
  });

  it("speaks about a junior by first name for a guardian", () => {
    const guardian = eventDayView({ day, snapshot, self: false })!;
    expect(guardian.label).toBe("Mara's first match");
  });

  it("names the weekday when the schedule was published on another day", () => {
    const event = {
      phase: "upcoming" as const,
      timezone: "UTC",
      schedulePublishedAt: "2026-12-04T16:10:00.000Z",
    };
    expect(publishedText(event, "2026-12-05T09:00:00.000Z")).toBe(
      "Schedule published Fri 4:10 PM. Courts can still change.",
    );
    expect(publishedText(event, "2026-12-04T18:00:00.000Z")).toBe(
      "Schedule published 4:10 PM. Courts can still change.",
    );
    // Once the event is live the line goes.
    expect(publishedText({ ...event, phase: "live" })).toBeNull();
    expect(publishedText({ phase: "upcoming", timezone: "UTC" })).toBeNull();
  });

  it("a live event keeps its own words", () => {
    const live = previewLiveDay("normal", NOW);
    const liveView = eventDayView({ ...live, self: true })!;
    expect(liveView.before).toBe(false);
    expect(liveView.live).toBe(true);
    expect(liveView.published).toBeNull();
    expect(liveView.label).toBe("Next match");
    expect(liveView.up).not.toBeNull();
    expect(
      answerLabel(
        { ...(liveView.answer as object), state: "live" } as never,
        you,
        false,
      ),
    ).toBe("On court now");
  });
});

describe('the "schedule published" notice', () => {
  it("opens the person's day at the event", () => {
    const link = "duna://events/golden-hour-open/my-day";
    expect(isLiveNoticeLink(link)).toBe(true);
    expect(
      liveNoticeLink({ deepLink: link, trigger: "schedule-published" }),
    ).toBe(link);
    // A match id on the notice does not send it to a match.
    expect(
      liveNoticeLink({
        deepLink: link,
        trigger: "schedule-published",
        matchId: "pv-b1",
      }),
    ).toBe(link);
  });
});

describe("a delayed match", () => {
  const { day, snapshot } = previewLiveDay("delayed", NOW);

  it("says the minutes and the new time on the answer and on its row", () => {
    const answer = dayAnswer(day, you);
    expect(answer.kind === "court" && answer.delayed).toMatch(
      /^Delayed 15 min, now \d{1,2}:\d{2} [AP]M$/,
    );
    const row = dayRows(day).find((item) => item.id === day.next!.id)!;
    expect(row.status).toEqual({ tone: "warn", text: "Delayed 15 min" });
    expect(row.detail).toMatch(
      /^Court 7, Pool B · Delayed 15 min, now \d{1,2}:\d{2} [AP]M$/,
    );
    expect(eventDayView({ day, snapshot, self: true })!.label).toBe(
      "Next match",
    );
  });

  it("stops saying it once the match is called, in play or over", () => {
    const base = { delayedMinutes: 15, scheduledAt: "2026-12-05T10:55:00Z" };
    expect(delayText({ ...base, state: "ready" }, "UTC")).toBe(
      "Delayed 15 min, now 10:55 AM",
    );
    expect(delayText({ ...base, state: "called" }, "UTC")).toBeNull();
    expect(delayText({ ...base, state: "live" }, "UTC")).toBeNull();
    expect(delayText({ ...base, state: "decided" }, "UTC")).toBeNull();
    expect(delayText({ state: "ready" }, "UTC")).toBeNull();
  });
});

describe("every row state in one day", () => {
  const { day } = previewLiveDay("states", NOW);
  const rows = dayRows(day);
  const row = (id: string) => rows.find((item) => item.id === id)!;

  it("a bye, a forfeit, a corrected result and a delay each have their words", () => {
    expect(row("pv-w1").status).toEqual({ tone: "neutral", text: "Bye" });
    expect(row("pv-w1").state).toBe("done");
    expect(row("pv-b1").status).toEqual({
      tone: "ok",
      text: "Won by forfeit",
    });
    expect(row("pv-b3").corrected).toMatch(/^Corrected \d{1,2}:\d{2} [AP]M$/);
    expect(row("pv-b3").detail).toContain("Result corrected after play");
    expect(row("pv-b5").status.text).toBe("Delayed 15 min");
  });

  it("a result waiting to be confirmed says so", () => {
    const pending = dayRows(previewLiveDay("pending", NOW).day);
    expect(pending.find((item) => item.id === "pv-b5")!.status).toEqual({
      tone: "warn",
      text: "Score to confirm",
    });
  });
});

describe("courts hidden from this reader", () => {
  it("says so instead of drawing an empty map, and no match carries a court", () => {
    const snapshot = withoutCourts(previewLiveDay("normal", NOW).snapshot);
    const view = eventDayView({ snapshot, self: true })!;
    expect(view.courtsHidden).toBe(true);
    expect(view.courts).toBeNull();
    expect(
      snapshot.divisions.flatMap((division) => division.matches),
    ).toSatisfy((matches: readonly { court?: unknown }[]) =>
      matches.every((match) => match.court === undefined),
    );
    expect(
      eventDayView({ ...previewLiveDay("normal", NOW), self: true })!
        .courtsHidden,
    ).toBe(false);
  });
});
