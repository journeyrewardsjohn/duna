import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { appRouter } from "@duna/api";
import { describe, expect, it } from "vitest";
import {
  capabilitiesFrom,
  demoCapabilities,
  EVENT_CAPABILITY_PROCEDURES,
  type EventCapability,
} from "./events-capabilities";

/** Every procedure path the API router serves today. */
function routerPaths(): string[] {
  const definition = (
    appRouter as unknown as { _def?: { procedures?: Record<string, unknown> } }
  )._def;
  return Object.keys(definition?.procedures ?? {});
}

const source = (file: string) =>
  readFileSync(
    fileURLToPath(
      new URL(`../../app/(next)/(hq)/events/${file}`, import.meta.url),
    ),
    "utf8",
  );
/** The event workspace's actions and the event-day desk's. */
const actionsSource = () =>
  ["actions.ts", "live-actions.ts"].map(source).join("\n");

describe("events capability switches", () => {
  it("turns a feature on only when its procedure exists", () => {
    expect(capabilitiesFrom(["operator.workspace"])).toEqual({
      messageEntrants: false,
      recordResult: false,
      changeFee: false,
    });
    const on = capabilitiesFrom([
      "operator.live.recordMatchResult",
      "operator.live.changeDivisionFee",
      // A longer name is another procedure, not this one.
      "operator.live.messageEntrantsPreview",
    ]);
    expect(on.recordResult).toBe(true);
    expect(on.changeFee).toBe(true);
    expect(on.messageEntrants).toBe(false);
  });

  it("keeps the demo's features on, except sending, which the demo never does", () => {
    expect(demoCapabilities.recordResult).toBe(true);
    expect(demoCapabilities.changeFee).toBe(true);
    expect(demoCapabilities.messageEntrants).toBe(false);
  });

  it("has every switch on against today's router, each wired to its procedure", () => {
    const text = actionsSource();
    // No action answers "needs API" any more: the three procedures landed.
    expect(text).not.toMatch(/needsApi\(/);
    const live = capabilitiesFrom(routerPaths());
    expect(live).toEqual({
      messageEntrants: true,
      recordResult: true,
      changeFee: true,
    });
    for (const [capability, path] of Object.entries(
      EVENT_CAPABILITY_PROCEDURES,
    ) as [EventCapability, string][]) {
      expect(
        text,
        `${capability} is on: an action must call ${path}`,
      ).toContain(`caller.${path}(`);
    }
    // A result and a fee change are saved only with the hash of the review
    // the person read: the server refuses anything that moved since.
    expect(text).toContain("caller.operator.live.recordMatchResultPreview(");
    expect(text).toContain("caller.operator.live.changeDivisionFeePreview(");
    expect(text.match(/previewHash: input\.previewHash/g)!.length).toBe(3);
  });

  it("calls only procedures the API router serves", () => {
    const paths = new Set(routerPaths());
    const called = [
      ...new Set(
        [
          ...actionsSource().matchAll(
            /caller\.((?:operator|public)\.[\w.]+)\(/g,
          ),
        ].map(
          (match) => match[1]!,
        ),
      ),
    ];
    expect(called.length).toBeGreaterThan(10);
    for (const path of called) expect(paths, path).toContain(path);
  });
});
