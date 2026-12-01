import { describe, expect, it } from "vitest";
import { PIN_LIMIT, pinKey, readPins, togglePin } from "./follow-store";

const TEAM = "d0230000-0000-4000-8000-000000001202";
const OTHER = "d0230000-0000-4000-8000-000000001203";

function memoryStore(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

describe("pinned teams on this device", () => {
  it("pins and unpins a team per event", () => {
    const store = memoryStore();
    expect(togglePin("golden-hour-open", TEAM, store)).toEqual([TEAM]);
    expect(togglePin("golden-hour-open", OTHER, store)).toEqual([TEAM, OTHER]);
    expect(readPins("another-event", store)).toEqual([]);
    expect(togglePin("golden-hour-open", TEAM, store)).toEqual([OTHER]);
    expect(store.data.get(pinKey("golden-hour-open"))).toBe(
      JSON.stringify([OTHER]),
    );
  });

  it("reads only team ids, whatever is in the store", () => {
    expect(
      readPins(
        "e",
        memoryStore({ [pinKey("e")]: JSON.stringify([TEAM, 4, "x", null]) }),
      ),
    ).toEqual([TEAM]);
    expect(readPins("e", memoryStore({ [pinKey("e")]: "{not json" }))).toEqual(
      [],
    );
    expect(readPins("e", undefined)).toEqual([]);
  });

  it("keeps working when the store refuses to write", () => {
    const store = {
      getItem: () => null,
      setItem: () => {
        throw new Error("quota");
      },
    };
    expect(togglePin("e", TEAM, store)).toEqual([TEAM]);
  });

  it("holds at most the server's limit of teams", () => {
    const store = memoryStore();
    for (let index = 0; index < PIN_LIMIT + 5; index += 1) {
      togglePin(
        "e",
        `d0230000-0000-4000-8000-${String(index).padStart(12, "0")}`,
        store,
      );
    }
    expect(readPins("e", store)).toHaveLength(PIN_LIMIT);
  });
});
