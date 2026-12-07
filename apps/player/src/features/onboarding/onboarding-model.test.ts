import { describe, expect, it } from "vitest";
import type { RatingOnboardingSubject } from "@duna/api";
import { onboardingSteps, shouldOpenOnLaunch } from "./onboarding-model";

const self = {
  personId: "4b1c3f3e-0d0e-4c43-9a51-3f1f6c1d2a10",
  self: true,
  onboardingStatus: "not-started",
} as RatingOnboardingSubject;

describe("Duna Rating onboarding", () => {
  it("asks the background question only for college and pro players, and Instagram never for a minor", () => {
    expect(onboardingSteps({ level: "pickup", isMinor: false })).toEqual([
      "intro",
      "level",
      "years",
      "instagram",
      "summary",
    ]);
    expect(
      onboardingSteps({ level: "pickup", isMinor: false, history: true }),
    ).toEqual(["intro", "level", "years", "history", "instagram", "summary"]);
    expect(onboardingSteps({ level: "collegiate", isMinor: true })).toEqual([
      "intro",
      "level",
      "years",
      "background",
      "summary",
    ]);
  });

  it("opens by itself only for a player who has not started and has not settled it on this device", () => {
    expect(shouldOpenOnLaunch([self], new Set())).toBe(true);
    expect(shouldOpenOnLaunch([self], new Set([self.personId]))).toBe(false);
    expect(
      shouldOpenOnLaunch(
        [{ ...self, onboardingStatus: "in-progress" }],
        new Set(),
      ),
    ).toBe(false);
  });
});
