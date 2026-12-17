import { describe, expect, it } from "vitest";
import type { RatingOnboardingSubject } from "@duna/api";
import {
  instagramLookupAllowed,
  instagramLookupKey,
  onboardingSteps,
  parseBirthDate,
  shouldOpenOnLaunch,
} from "./onboarding-model";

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

describe("typed date of birth", () => {
  const now = new Date("2026-12-07T12:00:00Z");
  it("asks about you right after the intro and reads typed dates", () => {
    expect(
      onboardingSteps({ level: null, isMinor: false, identity: true })[1],
    ).toBe("you");
    expect(parseBirthDate({ month: "3", day: "2", year: "1994" }, now)).toEqual(
      { ok: true, value: "1994-03-02" },
    );
    expect(
      parseBirthDate({ month: "02", day: "30", year: "1994" }, now).ok,
    ).toBe(false);
  });
});

describe("instagramLookupAllowed", () => {
  it("looks up only a well-formed handle of three or more, unless asked", () => {
    expect(instagramLookupAllowed(instagramLookupKey("@Sa"))).toBe(false);
    expect(instagramLookupAllowed(instagramLookupKey("@Sa"), true)).toBe(true);
    expect(instagramLookupAllowed(instagramLookupKey("@Sandy.Setter"))).toBe(
      true,
    );
    expect(instagramLookupAllowed("sandy..setter")).toBe(false);
    expect(instagramLookupAllowed("sandy setter", true)).toBe(false);
  });
});
