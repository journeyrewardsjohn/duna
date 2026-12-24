import { describe, expect, it } from "vitest";
import {
  BEATS,
  firstBeatOf,
  LAST_BEAT,
  reached,
  STEPS,
  stepMs,
  stillOf,
} from "./how-it-works-player";

describe("the how it works film", () => {
  it("goes through every step in order, and only forward", () => {
    const steps = BEATS.map((beat) => beat.step);
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
    expect(new Set(steps).size).toBe(STEPS.length);
  });

  it("asks an owner to publish before anything is live", () => {
    const at = (id: string) => BEATS.findIndex((beat) => beat.id === id);
    expect(at("ready")).toBeLessThan(at("press"));
    expect(at("press")).toBeLessThan(at("live"));
    expect(at("live")).toBe(LAST_BEAT);
  });

  it("starts a picked step at its first beat and rests on its last", () => {
    for (const index of STEPS.keys()) {
      expect(BEATS[firstBeatOf(index)]!.step).toBe(index);
      expect(BEATS[firstBeatOf(index) - 1]?.step).not.toBe(index);
      expect(BEATS[stillOf(index)]!.step).toBe(index);
      expect(BEATS[stillOf(index) + 1]?.step).not.toBe(index);
    }
  });

  it("keeps what earlier beats showed", () => {
    expect(reached(firstBeatOf(2), "photo")).toBe(true);
    expect(reached(firstBeatOf(1), "photo")).toBe(false);
  });

  it("times a step as the sum of its beats", () => {
    const total = STEPS.reduce((sum, _step, index) => sum + stepMs(index), 0);
    expect(total).toBe(BEATS.reduce((sum, beat) => sum + beat.ms, 0));
  });
});
