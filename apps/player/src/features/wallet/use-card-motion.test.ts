import { describe, expect, it, vi } from "vitest";

vi.mock("expo-network", () => ({}));
vi.mock("react-native", () => ({ AppState: { currentState: "active" } }));

import { cardLoopDecision } from "@duna/tideline-core";
import { isCellular } from "./use-card-motion";

describe("the card's loop on mobile data", () => {
  it("treats mobile data, and a network it cannot name, as cellular", () => {
    expect(isCellular({ type: "CELLULAR" })).toBe(true);
    expect(isCellular({ type: "UNKNOWN" })).toBe(true);
    expect(isCellular(undefined)).toBe(true);
    expect(isCellular({ type: "WIFI" })).toBe(false);
    expect(isCellular({ type: "ETHERNET" })).toBe(false);
  });

  it("so a 2 MB loop waits for Wi-Fi and a 1 MB loop plays", () => {
    const on = (type: string, loopBytes: number) =>
      cardLoopDecision(true, {
        selected: true,
        visible: true,
        reducedMotion: false,
        lowPower: false,
        dataSaver: false,
        cellular: isCellular({ type }),
        loopBytes,
      });
    expect(on("CELLULAR", 2_000_000)).toMatchObject({
      play: false,
      image: "poster",
      hold: "cellular-cap",
    });
    expect(on("CELLULAR", 1_000_000).play).toBe(true);
    expect(on("WIFI", 2_000_000).play).toBe(true);
  });
});
