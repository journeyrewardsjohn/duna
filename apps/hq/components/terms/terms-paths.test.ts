import { describe, expect, it } from "vitest";
import { clubTermsApply } from "./terms-paths";

describe("where the club terms screen shows", () => {
  it("asks on ordinary pages", () => {
    for (const path of ["/", "/people", "/money", "/schedule", "/eventsx"])
      expect(clubTermsApply(path)).toBe(true);
  });
  it("never holds up an event, check-in, Settings or the account", () => {
    for (const path of [
      "/events",
      "/events/123/desk",
      "/events/matches/123",
      "/schedule/check-in",
      "/settings/plan",
      "/account",
    ])
      expect(clubTermsApply(path)).toBe(false);
  });
});
