import { describe, expect, it } from "vitest";
import {
  decideLiveNotice,
  liveNoticeCopy,
  OPERATIONAL_TRIGGERS,
  type LiveNoticeRecipient,
  type LiveNoticeTrigger,
} from "./notice-copy";

const reachable: LiveNoticeRecipient = {
  hasAccount: true,
  isMinor: false,
  hasVerifiedGuardian: false,
  blockedClub: false,
  mutedClub: false,
  inQuietHours: false,
  deviceCount: 1,
};
const TRIGGERS: LiveNoticeTrigger[] = [
  "event-live",
  "up-soon",
  "court-changed",
  "time-changed",
  "called-to-court",
  "result-next",
];

describe("who a notice reaches", () => {
  it("sends to a reachable adult for every trigger", () => {
    for (const trigger of TRIGGERS)
      expect(decideLiveNotice(trigger, reachable), trigger).toEqual({
        send: true,
      });
  });

  it("a block always wins, then the guardian rule, then mute and quiet hours", () => {
    expect(
      decideLiveNotice("called-to-court", { ...reachable, blockedClub: true }),
    ).toEqual({ send: false, reason: "blocked" });
    expect(
      decideLiveNotice("called-to-court", { ...reachable, hasAccount: false }),
    ).toEqual({ send: false, reason: "no-account" });
    expect(
      decideLiveNotice("called-to-court", { ...reachable, isMinor: true }),
    ).toEqual({ send: false, reason: "no-guardian" });
    expect(
      decideLiveNotice("called-to-court", {
        ...reachable,
        isMinor: true,
        hasVerifiedGuardian: true,
      }),
    ).toEqual({ send: true });
    expect(
      decideLiveNotice("up-soon", { ...reachable, deviceCount: 0 }),
    ).toEqual({ send: false, reason: "no-device" });
  });

  it("holds everything but a court change, a time change and a call in quiet hours or on mute", () => {
    for (const trigger of TRIGGERS) {
      const operational = OPERATIONAL_TRIGGERS.has(trigger);
      expect(
        decideLiveNotice(trigger, { ...reachable, inQuietHours: true }),
        trigger,
      ).toEqual(
        operational ? { send: true } : { send: false, reason: "quiet-hours" },
      );
      expect(
        decideLiveNotice(trigger, { ...reachable, mutedClub: true }),
        trigger,
      ).toEqual(
        operational ? { send: true } : { send: false, reason: "muted" },
      );
    }
    expect([...OPERATIONAL_TRIGGERS].sort()).toEqual([
      "called-to-court",
      "court-changed",
      "result-corrected",
      "scorekeeper-displaced",
      "time-changed",
    ]);
  });
});

describe("the words of a notice", () => {
  const match = {
    eventTitle: "Golden Hour Open",
    matchLabel: "Quarter-final 2",
    teams: ["Ortega / Lim", "Park / Reyes"] as const,
  };

  it("says only what the event holds", () => {
    expect(
      liveNoticeCopy({
        ...match,
        trigger: "up-soon",
        court: "Court 7",
        time: "10:40 AM",
      }),
    ).toEqual({
      title: "You're up soon on Court 7",
      body: "Ortega / Lim vs Park / Reyes · Quarter-final 2 · 10:40 AM",
    });
    expect(
      liveNoticeCopy({
        ...match,
        trigger: "court-changed",
        fromCourt: "Court 7",
        court: "Court 9",
      }),
    ).toEqual({
      title: "Court changed: Court 7 to Court 9",
      body: "Ortega / Lim vs Park / Reyes · Quarter-final 2",
    });
    expect(
      liveNoticeCopy({
        ...match,
        trigger: "time-changed",
        time: "11:20 AM",
        court: "Court 9",
      }),
    ).toEqual({
      title: "New time: 11:20 AM",
      body: "Ortega / Lim vs Park / Reyes · Quarter-final 2 · Court 9",
    });
    expect(
      liveNoticeCopy({ ...match, trigger: "called-to-court", court: "Court 9" })
        .title,
    ).toBe("Go to Court 9 now");
  });

  it("names the next match only when there is one, and a place only when it is final", () => {
    expect(
      liveNoticeCopy({
        ...match,
        trigger: "result-next",
        won: true,
        next: {
          kind: "match",
          label: "Semi-final 1",
          court: "Court 4",
          time: "12:10 PM",
        },
      }),
    ).toEqual({
      title: "You won · Quarter-final 2",
      body: "Next: Semi-final 1 · Court 4 · 12:10 PM",
    });
    expect(
      liveNoticeCopy({
        ...match,
        trigger: "result-next",
        won: false,
        next: { kind: "place", place: 5, tied: true },
      }),
    ).toEqual({
      title: "Result in · Quarter-final 2",
      body: "Finished 5th (shared).",
    });
    expect(
      liveNoticeCopy({
        ...match,
        trigger: "result-next",
        won: true,
        next: { kind: "waiting" },
      }).body,
    ).toBe("The next match is set when other results are in.");
    expect(
      liveNoticeCopy({
        ...match,
        trigger: "result-next",
        won: false,
        followedTeam: "Park / Reyes",
      }).title,
    ).toBe("Park / Reyes lost · Quarter-final 2");
  });

  it("tells a displaced scorekeeper how their turn ended", () => {
    expect(
      liveNoticeCopy({
        ...match,
        trigger: "scorekeeper-displaced",
        displaced: "taken_over",
      }),
    ).toEqual({
      title: "You are no longer keeping score",
      body: "The club took over scoring of Ortega / Lim vs Park / Reyes · Quarter-final 2.",
    });
    expect(
      liveNoticeCopy({
        ...match,
        trigger: "scorekeeper-displaced",
        displaced: "replaced_stale",
      }).body,
    ).toBe(
      "Someone else took over the score of Ortega / Lim vs Park / Reyes · Quarter-final 2 after this device went quiet.",
    );
  });

  it("says what a correction changed: the new score and the reason to the two teams, the change to the others", () => {
    expect(
      liveNoticeCopy({
        ...match,
        trigger: "result-corrected",
        correction: {
          role: "corrected",
          opponent: "Park / Reyes",
          score: "21-18, 21-19",
          reason: "The score sheet had the teams the wrong way round",
        },
      }),
    ).toEqual({
      title: "Result corrected · Quarter-final 2",
      body: "Your result against Park / Reyes was corrected to 21-18, 21-19 by the club. Reason: The score sheet had the teams the wrong way round",
    });
    expect(
      liveNoticeCopy({
        ...match,
        trigger: "result-corrected",
        correction: {
          role: "corrected",
          forfeit: true,
          reason: "Entered on the wrong match",
        },
      }).body,
    ).toBe(
      "Your result was corrected to a forfeit by the club. Reason: Entered on the wrong match",
    );
    expect(
      liveNoticeCopy({
        trigger: "result-corrected",
        eventTitle: "Golden Hour Open",
        correction: {
          role: "affected",
          changes: [
            "Now in Semi-final 1 against Ortega / Lim (Court 3, 11:20 AM).",
            "Pool A: now 2nd (was 1st).",
          ],
        },
      }),
    ).toEqual({
      title: "A corrected result changed your day",
      body: "Now in Semi-final 1 against Ortega / Lim (Court 3, 11:20 AM). Pool A: now 2nd (was 1st).",
    });
  });

  it("gives each entrant their final place once results are confirmed", () => {
    expect(
      liveNoticeCopy({
        trigger: "final-placing",
        eventTitle: "Golden Hour Open",
        placing: { place: 3, tied: true, division: "Open" },
        forName: "Juno",
      }),
    ).toEqual({
      title: "Golden Hour Open",
      body: "Juno: Results are confirmed. You finished 3rd (shared) in Open.",
    });
  });

  it("tells a guardian which junior it is about, and never leaves a body empty", () => {
    expect(
      liveNoticeCopy({
        ...match,
        trigger: "called-to-court",
        court: "Court 9",
        forName: "Juno",
      }).body,
    ).toBe("Juno: Ortega / Lim vs Park / Reyes · Quarter-final 2");
    expect(
      liveNoticeCopy({ trigger: "up-soon", eventTitle: "Golden Hour Open" }),
    ).toEqual({ title: "You're up soon", body: "Golden Hour Open" });
  });
});
