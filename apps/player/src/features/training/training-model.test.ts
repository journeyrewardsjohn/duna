import { describe, expect, it } from "vitest";
import {
  blockGroups,
  loadLabel,
  milestoneLine,
  pendingCheckIn,
  programProgress,
} from "./training-model";
import { previewTraining } from "./preview-training";

describe("training model", () => {
  const workspace = previewTraining();

  it("groups blocks that start together, in order", () => {
    const groups = blockGroups(workspace.nextPractice!.practice!.blocks);
    expect(groups.map(([minute]) => minute)).toEqual([0, 10, 30, 56, 72]);
    expect(groups[1]?.[1].map((block) => block.lane)).toEqual([
      "Court 1",
      "Court 2",
    ]);
  });

  it("says progress in sessions, never more than scheduled", () => {
    expect(programProgress(workspace.programs[0]!)).toEqual({
      fraction: 7 / 16,
      label: "7 of 16 sessions done",
    });
    expect(
      programProgress({ completedSessionCount: 3, scheduledSessionCount: 0 }),
    ).toBeNull();
    expect(
      programProgress({ completedSessionCount: 9, scheduledSessionCount: 8 })
        ?.label,
    ).toBe("8 of 8 sessions done");
  });

  it("counts days to the milestone by calendar date", () => {
    const now = new Date(2026, 10, 29, 23, 0).getTime();
    expect(milestoneLine({ title: "Open", startsOn: "2026-12-16" }, now)).toBe(
      "Open in 17 days",
    );
    expect(milestoneLine({ title: "Open", startsOn: "2026-11-30" }, now)).toBe(
      "Open tomorrow",
    );
  });

  it("names planned load as the coach's plan out of 100", () => {
    expect(loadLabel(68)).toBe("Planned load 68 of 100");
  });

  it("finds the session still waiting for a check-in", () => {
    expect(pendingCheckIn(workspace.recentSessions)?.title).toBe(
      "Defend, Convert, Repeat",
    );
    expect(
      pendingCheckIn([
        {
          ...workspace.recentSessions[0]!,
          response: {
            attendanceStatus: "attended",
            submittedAt: "2026-11-27T12:00:00.000Z",
          },
        },
      ]),
    ).toBeUndefined();
  });
});
