import { describe, expect, it } from "vitest";
import { finishFlowTarget } from "./finish-flow";

const checkout = "https://duna.coach/app/checkout/sunset-open?division=d1";

describe("leaving a confirmation", () => {
  it("replaces the checkout with the entry, the plans or home", () => {
    expect(
      finishFlowTarget({ href: "/app/events/sunset-open" }, checkout),
    ).toBe("https://duna.coach/app/events/sunset-open");
    expect(finishFlowTarget({ href: "/app/play" }, checkout)).toBe(
      "https://duna.coach/app/play",
    );
    expect(finishFlowTarget({ href: "/app" }, checkout)).toBe(
      "https://duna.coach/app",
    );
  });

  it("leaves files, new tabs, other sites and this page alone", () => {
    expect(
      finishFlowTarget({ href: "/calendar.ics", download: true }, checkout),
    ).toBeUndefined();
    expect(
      finishFlowTarget({ href: "/app/play", target: "_blank" }, checkout),
    ).toBeUndefined();
    expect(
      finishFlowTarget({ href: "https://maps.apple.com/?q=x" }, checkout),
    ).toBeUndefined();
    expect(finishFlowTarget({ href: "#purchase" }, checkout)).toBeUndefined();
    expect(
      finishFlowTarget({ href: "data:text/calendar,x" }, checkout),
    ).toBeUndefined();
  });
});
