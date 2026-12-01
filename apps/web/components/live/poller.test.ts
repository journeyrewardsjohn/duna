import { describe, expect, it, vi } from "vitest";
import {
  createPoller,
  pollDelay,
  PollHttpError,
  type PollAnswer,
  type PollEnvironment,
  type PollState,
} from "./poller";

function harness(
  answers: ((version: string) => Promise<PollAnswer<string>>)[] = [],
) {
  let visible = true;
  let online = true;
  let wake: (() => void) | undefined;
  let clock = 1_000;
  const timers: { run: () => void; at: number; id: number }[] = [];
  let ids = 0;
  const environment: PollEnvironment = {
    isVisible: () => visible,
    isOnline: () => online,
    subscribe(callback) {
      wake = callback;
      return () => {
        wake = undefined;
      };
    },
    setTimer(run, ms) {
      const id = ++ids;
      timers.push({ run, at: clock + ms, id });
      return id;
    },
    clearTimer(handle) {
      const index = timers.findIndex((timer) => timer.id === handle);
      if (index >= 0) timers.splice(index, 1);
    },
    now: () => clock,
  };
  const load = vi.fn(
    async (
      version: string,
      signal: AbortSignal,
    ): Promise<PollAnswer<string>> => {
      if (signal.aborted) throw new Error("abort");
      const next = answers.shift();
      return next ? next(version) : { changed: false as const, version };
    },
  );
  const states: PollState[] = [];
  const data: string[] = [];
  const poller = createPoller<string>({
    version: "v1",
    load,
    onData: (value) => data.push(value),
    onState: (state) => states.push(state),
    environment,
  });
  /** Runs the next timer (advancing the clock to it) and lets it settle. */
  const tick = async () => {
    const next = timers.shift();
    if (!next) return false;
    clock = next.at;
    next.run();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    return true;
  };
  return {
    poller,
    load,
    states,
    data,
    timers,
    tick,
    hide() {
      visible = false;
      wake?.();
    },
    async show() {
      visible = true;
      wake?.();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    },
    setOnline(value: boolean) {
      online = value;
    },
    nextDelay: () => (timers[0] ? timers[0].at - clock : undefined),
  };
}

describe("the live poll", () => {
  it("asks once per interval with the version it holds, and applies a change", async () => {
    const h = harness([
      async (version) => ({ changed: false, version }),
      async () => ({ changed: true, version: "v2", data: "fresh" }),
    ]);
    h.poller.start();
    expect(h.load).not.toHaveBeenCalled();
    expect(h.nextDelay()).toBe(5_000);
    await h.tick();
    expect(h.load).toHaveBeenCalledTimes(1);
    expect(h.load.mock.calls[0]![0]).toBe("v1");
    expect(h.data).toEqual([]);
    await h.tick();
    expect(h.data).toEqual(["fresh"]);
    await h.tick();
    expect(h.load.mock.calls[2]![0]).toBe("v2");
    expect(h.poller.getState().status).toBe("ready");
  });

  it("stops while the tab is hidden and asks at once when it is shown again", async () => {
    const h = harness();
    h.poller.start();
    await h.tick();
    expect(h.load).toHaveBeenCalledTimes(1);
    h.hide();
    expect(h.timers).toHaveLength(0);
    expect(await h.tick()).toBe(false);
    expect(h.load).toHaveBeenCalledTimes(1);
    await h.show();
    expect(h.load).toHaveBeenCalledTimes(2);
    expect(h.timers).toHaveLength(1);
  });

  it("drops the request in flight when the tab is hidden", async () => {
    let signal: AbortSignal | undefined;
    const h = harness();
    h.load.mockImplementationOnce(
      (_version, incoming) =>
        new Promise<PollAnswer<string>>((_resolve, reject) => {
          signal = incoming;
          incoming.addEventListener("abort", () => reject(new Error("abort")));
        }),
    );
    h.poller.start();
    await h.tick();
    h.hide();
    expect(signal?.aborted).toBe(true);
    expect(h.poller.getState().status).toBe("ready");
  });

  it("never has two requests in flight", async () => {
    let release: (() => void) | undefined;
    const h = harness();
    h.load.mockImplementationOnce(
      (version) =>
        new Promise<PollAnswer<string>>((resolve) => {
          release = () => resolve({ changed: false, version });
        }),
    );
    h.poller.start();
    await h.tick();
    h.poller.refresh();
    h.poller.refresh();
    expect(h.load).toHaveBeenCalledTimes(1);
    release?.();
    await Promise.resolve();
  });

  it("waits longer after each failure and keeps the time of the last good answer", async () => {
    const fail = async (): Promise<PollAnswer<string>> => {
      throw new PollHttpError(500, "ref-1");
    };
    const h = harness([fail, fail, fail]);
    h.poller.start();
    await h.tick();
    expect(h.poller.getState()).toMatchObject({
      status: "failed",
      failures: 1,
      reference: "ref-1",
      asOf: 1_000,
    });
    expect(h.nextDelay()).toBe(10_000);
    await h.tick();
    expect(h.nextDelay()).toBe(20_000);
    await h.tick();
    expect(h.nextDelay()).toBe(40_000);
    // Recovery: back to the normal interval, and the time moves on.
    await h.tick();
    expect(h.poller.getState()).toMatchObject({ status: "ready", failures: 0 });
    expect(h.nextDelay()).toBe(5_000);
    expect(h.states.some((state) => state.status === "updating")).toBe(true);
  });

  it("says offline without a request when the browser is offline, and when the network drops", async () => {
    const h = harness([
      async () => {
        throw new TypeError("Failed to fetch");
      },
    ]);
    h.poller.start();
    await h.tick();
    expect(h.poller.getState().status).toBe("offline");
    h.setOnline(false);
    await h.tick();
    expect(h.load).toHaveBeenCalledTimes(1);
    expect(h.poller.getState().status).toBe("offline");
    h.setOnline(true);
    await h.show();
    expect(h.poller.getState().status).toBe("ready");
  });

  it("stops for good", async () => {
    const h = harness();
    h.poller.start();
    h.poller.stop();
    expect(h.timers).toHaveLength(0);
    h.poller.refresh();
    expect(h.load).not.toHaveBeenCalled();
  });

  it("caps the wait at a minute", () => {
    expect(pollDelay(0)).toBe(5_000);
    expect(pollDelay(3)).toBe(40_000);
    expect(pollDelay(10)).toBe(60_000);
  });
});
