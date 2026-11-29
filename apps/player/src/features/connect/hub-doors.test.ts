import { describe, expect, it } from "vitest";
import { routesForTab } from "../../app/router";
import { CONNECT_DOORS, IMPROVE_DOORS } from "./hub-doors";

describe("hub doors", () => {
  it("Improve keeps a way into every destination it listed", () => {
    const listed = routesForTab("improve").filter(
      (route) => route !== "performance",
    );
    expect(Object.keys(IMPROVE_DOORS).sort()).toEqual([...listed].sort());
    expect(routesForTab("improve")).toContain("performance");
  });

  it("Connect keeps a way into every destination it listed", () => {
    expect([...CONNECT_DOORS].sort()).toEqual(
      [...routesForTab("connect")].sort(),
    );
  });
});
