import { describe, expect, it, vi } from "vitest";
import { createPoller, pollDelay } from "./live-poll";

/** Timers the test fires by hand. */
function timers() {
  const pending: { fn: () => void; ms: number; handle: number }[] = [];
  let next = 0;
  return {
    pending,
    setTimer: (fn: () => void, ms: number) => {
      next += 1;
      pending.push({ fn, ms, handle: next });
      return next;
    },
    clearTimer: (handle: unknown) => {
      const index = pending.findIndex((entry) => entry.handle === handle);
      if (index >= 0) pending.splice(index, 1);
    },
    fire: () => pending.shift()?.fn(),
  };
}
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("pollDelay", () => {
  it("doubles for each failure in a row and stops at the cap", () => {
    expect(pollDelay(0, 5_000, 60_000)).toBe(5_000);
    expect(pollDelay(1, 5_000, 60_000)).toBe(10_000);
    expect(pollDelay(3, 5_000, 60_000)).toBe(40_000);
    expect(pollDelay(4, 5_000, 60_000)).toBe(60_000);
    expect(pollDelay(40, 5_000, 60_000)).toBe(60_000);
  });
});

describe("createPoller", () => {
  it("polls at once, then again after the base wait", async () => {
    const clock = timers();
    const run = vi.fn(() => Promise.resolve());
    const poller = createPoller({ run, baseMs: 5_000, ...clock });
    poller.start();
    await settle();
    expect(run).toHaveBeenCalledTimes(1);
    expect(clock.pending.map((entry) => entry.ms)).toEqual([5_000]);
    clock.fire();
    await settle();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("backs off on errors and returns to the base wait after a good answer", async () => {
    const clock = timers();
    let fail = true;
    const run = vi.fn(() =>
      fail ? Promise.reject(new Error("down")) : Promise.resolve(),
    );
    const poller = createPoller({ run, baseMs: 5_000, ...clock });
    poller.start();
    await settle();
    expect(clock.pending[0]?.ms).toBe(10_000);
    clock.fire();
    await settle();
    expect(clock.pending[0]?.ms).toBe(20_000);
    expect(poller.failures()).toBe(2);
    fail = false;
    clock.fire();
    await settle();
    expect(poller.failures()).toBe(0);
    expect(clock.pending[0]?.ms).toBe(5_000);
  });

  it("stops in the background and polls at once on return", async () => {
    const clock = timers();
    const run = vi.fn(() => Promise.resolve());
    const poller = createPoller({ run, ...clock });
    poller.start();
    await settle();
    poller.pause();
    expect(clock.pending).toHaveLength(0);
    poller.resume();
    await settle();
    expect(run).toHaveBeenCalledTimes(2);
    expect(clock.pending).toHaveLength(1);
  });

  it("abandons a poll in flight when paused: no failure, no timer", async () => {
    const clock = timers();
    let seen: AbortSignal | undefined;
    const run = vi.fn(
      (signal: AbortSignal) =>
        new Promise<void>((_resolve, reject) => {
          seen = signal;
          signal.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    );
    const poller = createPoller({ run, ...clock });
    poller.start();
    poller.pause();
    await settle();
    expect(seen?.aborted).toBe(true);
    expect(poller.failures()).toBe(0);
    expect(clock.pending).toHaveLength(0);
  });

  it("stop ends it for good", async () => {
    const clock = timers();
    const run = vi.fn(() => Promise.resolve());
    const poller = createPoller({ run, ...clock });
    poller.start();
    await settle();
    poller.stop();
    poller.now();
    poller.resume();
    await settle();
    expect(run).toHaveBeenCalledTimes(1);
    expect(clock.pending).toHaveLength(0);
  });
});
