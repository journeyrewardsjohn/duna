import { describe, expect, it } from "vitest";
import {
  askPanelHref,
  askRequestFromLocation,
  parseAskAddress,
} from "./ask-link";

const id = "30000000-0000-4000-8000-000000000001";

describe("Ask Duna addresses", () => {
  it("reads /ask, /ask/history and /ask/<conversation>; nothing else", () => {
    expect(parseAskAddress([])).toEqual({ kind: "new" });
    expect(parseAskAddress(["history"])).toEqual({ kind: "history" });
    expect(parseAskAddress([id.toUpperCase()])).toEqual({
      kind: "conversation",
      id,
    });
    expect(parseAskAddress(["nope"])).toBeUndefined();
    expect(parseAskAddress([id, "x"])).toBeUndefined();
  });

  it("opens the docked panel on Today with the same thing", () => {
    expect(askPanelHref({ kind: "new" })).toBe("/?duna=ask");
    expect(askPanelHref({ kind: "history" })).toBe("/?duna=ask&ask=history");
    expect(askPanelHref({ kind: "conversation", id })).toBe(
      `/?duna=ask&conversation=${id}`,
    );
  });

  it("turns the address back into the panel's request", () => {
    expect(askRequestFromLocation("?x=1")).toBeUndefined();
    expect(askRequestFromLocation("?duna=ask")).toEqual({});
    expect(askRequestFromLocation(`?duna=ask&conversation=${id}`)).toEqual({
      conversationId: id,
    });
    expect(askRequestFromLocation("?duna=ask&conversation=bad")).toEqual({});
    expect(askRequestFromLocation("?duna=ask&ask=history")).toEqual({
      view: "history",
    });
  });

  it("carries a task handed over by an older page, read only for Ask Duna links", () => {
    let reads = 0;
    const handoff = () => {
      reads += 1;
      return { prompt: "Plan next week", submit: true };
    };
    expect(askRequestFromLocation("?x=1", handoff)).toBeUndefined();
    expect(reads).toBe(0);
    expect(askRequestFromLocation("?duna=ask", handoff)).toEqual({
      prompt: "Plan next week",
      submit: true,
    });
  });
});
