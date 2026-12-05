import { describe, expect, it } from "vitest";
import { sendWords } from "./scorekeeper";

describe("the offline words on the score sheet", () => {
  it("F5: beach, poor signal: the sheet keeping a set offline says the turn can be taken after three minutes", () => {
    const offline = sendWords({ kind: "offline", waiting: 4 }, 3);
    expect(offline).toMatchObject({ tone: "warn", chip: "Waiting to send: 4" });
    expect(offline.note).toBe(
      "No signal. Points are kept on this phone and sent in order when it returns. After 3 minutes without signal someone else can take over the score, and points not sent by then stay on this phone only.",
    );
    expect(offline.note).not.toContain("Keep scoring");
    // The server's own minutes are used when the sheet has them.
    expect(sendWords({ kind: "offline", waiting: 1 }, 5).note).toContain(
      "After 5 minutes without signal",
    );
  });
});
