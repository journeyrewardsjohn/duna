import { describe, expect, it } from "vitest";
import { demoEventIds } from "./events-demo";
import {
  DEMO_DELAY_MINUTES,
  demoDecidedStates,
  demoDeskStates,
  demoLiveEvent,
  demoStreamStates,
  liveDemoClassic,
  liveDemoDay,
} from "./live-demo-map";

describe("the demo club's Duna Live events", () => {
  it("maps the live and the finished event, and nothing else", () => {
    expect(demoLiveEvent(demoEventIds.live)).toBe(liveDemoDay);
    expect(demoLiveEvent(demoEventIds.finished)).toBe(liveDemoClassic);
    expect(demoLiveEvent(demoEventIds.draftDoubles)).toBeUndefined();
  });
});

describe("states the demo day must be able to show", () => {
  interface Court {
    readonly now?: { readonly state: string };
    readonly next?: {
      readonly state: string;
      readonly delayedMinutes?: number;
    };
  }
  const courts: readonly Court[] = [
    { now: { state: "live" }, next: { state: "ready" } },
    { next: { state: "waiting" } },
    { next: { state: "ready" } },
    {},
  ];
  const desk = { version: "v1", courts };

  it("delays the next match of one court that has nothing on it", () => {
    const shown = demoDeskStates(desk);
    expect(shown.courts.map((court) => court.next?.delayedMinutes)).toEqual([
      undefined,
      DEMO_DELAY_MINUTES,
      undefined,
      undefined,
    ]);
    // The rest of the answer is the server's.
    expect(shown.version).toBe("v1");
    expect(shown.courts[0]).toBe(desk.courts[0]);
  });

  it("leaves a desk that already has a delayed court, or no court to delay", () => {
    const late: { courts: readonly Court[] } = {
      courts: [
        { next: { state: "ready", delayedMinutes: 20 } },
        { next: { state: "ready" } },
      ],
    };
    expect(demoDeskStates(late)).toBe(late);
    const busy: { courts: readonly Court[] } = {
      courts: [{ now: { state: "live" } }, {}],
    };
    expect(demoDeskStates(busy)).toBe(busy);
  });

  it("shows one decided match as a forfeit, on the first page, never a corrected one", () => {
    interface Decided {
      readonly id: number;
      readonly score?: {
        readonly sets: readonly (readonly [number, number])[];
        readonly forfeit?: boolean;
      };
      readonly corrected?: { readonly at: string; readonly afterPlay: boolean };
    }
    const match = (id: number, corrected = false): Decided => ({
      id,
      score: { sets: [[21, 15]] },
      ...(corrected ? { corrected: { at: "x", afterPlay: false } } : {}),
    });
    const many = Array.from({ length: 8 }, (_, index) => match(index));
    const shown = demoDecidedStates(many);
    expect(shown.filter((entry) => entry.score?.forfeit)).toHaveLength(1);
    expect(shown[5]?.score).toEqual({ sets: [], forfeit: true });
    const few = demoDecidedStates([match(0, true), match(1)]);
    expect(few[0]?.score?.forfeit).toBeUndefined();
    expect(few[1]?.score?.forfeit).toBe(true);
    expect(demoDecidedStates([])).toEqual([]);
    expect(demoDecidedStates(shown)).toBe(shown);
  });

  it("shows one match's second camera as having lost signal", () => {
    const streams = {
      setting: "on",
      matches: [
        { matchId: "a", streams: [{ id: 1, status: "live" }] },
        {
          matchId: "b",
          streams: [
            { id: 2, status: "live" },
            { id: 3, status: "live" },
          ],
        },
      ],
    };
    const shown = demoStreamStates(streams);
    expect(shown.matches[1]?.streams.map((stream) => stream.status)).toEqual([
      "live",
      "lost",
    ]);
    expect(shown.matches[0]).toBe(streams.matches[0]);
    expect(demoStreamStates(shown)).toBe(shown);
  });
});
