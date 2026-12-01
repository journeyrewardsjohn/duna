import { describe, expect, it } from "vitest";
import {
  durationLabel,
  heatLevel,
  isAnalysing,
  isInProgress,
  runLabel,
  statusLabel,
  statusTone,
} from "./video-model";

describe("video model", () => {
  it("says how long a recording runs", () => {
    expect(durationLabel(undefined)).toBe("Recording");
    expect(durationLabel(20)).toBe("1m");
    expect(durationLabel(12 * 60)).toBe("12m");
    expect(durationLabel(3_900)).toBe("1h 5m");
  });

  it("keeps Solar for a stream in progress only", () => {
    expect(statusTone("live")).toBe("live");
    for (const status of [
      "draft",
      "uploading",
      "processing",
      "ready",
      "ended",
      "failed",
      "deleted",
    ] as const) {
      expect(statusTone(status)).not.toBe("live");
    }
  });

  it("names every status and knows which are still in progress", () => {
    expect(statusLabel("ready")).toBe("Ready to review");
    expect(statusLabel("deleted")).toBe("Unavailable");
    expect(isInProgress("processing")).toBe(true);
    expect(isInProgress("ready")).toBe(false);
    expect(isInProgress("failed")).toBe(false);
  });

  it("describes the analysis run", () => {
    expect(runLabel(undefined)).toBe("Evidence ready to analyze");
    expect(isAnalysing(undefined)).toBe(false);
  });

  it("grades a court cell against the busiest one", () => {
    expect(heatLevel(8, 10)).toBe("strong");
    expect(heatLevel(5, 10)).toBe("medium");
    expect(heatLevel(1, 10)).toBe("light");
    expect(heatLevel(0, 0)).toBe("light");
  });
});
