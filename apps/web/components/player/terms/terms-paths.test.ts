import { describe, expect, it } from "vitest";
import { termsScreenApplies } from "./terms-paths";

describe("where the terms screen shows", () => {
  it("asks on ordinary pages", () => {
    for (const path of ["/app", "/app/play", "/app/scores", "/app/settingsx"])
      expect(termsScreenApplies(path)).toBe(true);
  });
  it("leaves Settings and scoring open", () => {
    for (const path of ["/app/settings", "/app/settings/privacy", "/app/score"])
      expect(termsScreenApplies(path)).toBe(false);
  });
});
