import { describe, expect, it, vi } from "vitest";
import { createSearchRunner, type SearchView } from "./live-search";

function harness(
  search: (query: string, signal: AbortSignal) => Promise<readonly string[]>,
) {
  const timers: { fn: () => void; ms: number; handle: number }[] = [];
  const views: SearchView<string>[] = [];
  let next = 0;
  const runner = createSearchRunner<string>({
    search,
    onChange: (view) => views.push(view),
    setTimer: (fn, ms) => {
      next += 1;
      timers.push({ fn, ms, handle: next });
      return next;
    },
    clearTimer: (handle) => {
      const index = timers.findIndex((entry) => entry.handle === handle);
      if (index >= 0) timers.splice(index, 1);
    },
  });
  return {
    runner,
    views,
    timers,
    fire: () => timers.shift()?.fn(),
    last: () => views.at(-1)!,
  };
}
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("createSearchRunner", () => {
  it("asks nothing under two letters", () => {
    const search = vi.fn(() => Promise.resolve([]));
    const h = harness(search);
    h.runner.set("m");
    expect(h.last().status).toBe("short");
    expect(h.timers).toHaveLength(0);
    expect(search).not.toHaveBeenCalled();
  });

  it("waits 200 ms after the last key, then asks once", async () => {
    const search = vi.fn((query: string) => Promise.resolve([query]));
    const h = harness(search);
    h.runner.set("ma");
    h.runner.set("mar");
    expect(h.timers.map((entry) => entry.ms)).toEqual([200]);
    h.fire();
    await settle();
    expect(search).toHaveBeenCalledTimes(1);
    expect(search.mock.calls[0]![0]).toBe("mar");
    expect(h.last()).toMatchObject({
      status: "ready",
      results: ["mar"],
      answered: "mar",
    });
  });

  it("keeps the previous results while the next ones load", async () => {
    const h = harness((query) => Promise.resolve([query]));
    h.runner.set("ma");
    h.fire();
    await settle();
    h.runner.set("max");
    expect(h.last()).toMatchObject({
      status: "loading",
      results: ["ma"],
      answered: "ma",
      query: "max",
    });
  });

  it("abandons a stale request: its late answer never shows", async () => {
    const pending: {
      query: string;
      signal: AbortSignal;
      resolve: (results: string[]) => void;
    }[] = [];
    const h = harness(
      (query, signal) =>
        new Promise((resolve) => pending.push({ query, signal, resolve })),
    );
    h.runner.set("ma");
    h.fire();
    h.runner.set("mar");
    expect(pending[0]!.signal.aborted).toBe(true);
    h.fire();
    pending[1]!.resolve(["Mara Lewis"]);
    await settle();
    pending[0]!.resolve(["Max K."]);
    await settle();
    expect(h.last().results).toEqual(["Mara Lewis"]);
    expect(h.last().answered).toBe("mar");
  });

  it("a failure keeps the earlier results and can be retried", async () => {
    let fail = false;
    const h = harness((query) =>
      fail ? Promise.reject(new Error("down")) : Promise.resolve([query]),
    );
    h.runner.set("ma");
    h.fire();
    await settle();
    fail = true;
    h.runner.set("mar");
    h.fire();
    await settle();
    expect(h.last()).toMatchObject({ status: "failed", results: ["ma"] });
    fail = false;
    h.runner.retry();
    h.fire();
    await settle();
    expect(h.last()).toMatchObject({ status: "ready", results: ["mar"] });
  });

  it("clearing the field clears the results and stops the request", () => {
    const h = harness(() => new Promise(() => undefined));
    h.runner.set("ma");
    h.fire();
    h.runner.set("");
    expect(h.last()).toMatchObject({ status: "short", results: [] });
  });
});
