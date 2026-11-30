import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { appRouter } from "@duna/api";
import { describe, expect, it } from "vitest";
import {
  capabilitiesFrom,
  TRAINING_CAPABILITY_PROCEDURES,
  type TrainingCapability,
} from "./training-capabilities";

/** Every procedure path the API router serves today. */
function routerPaths(): string[] {
  const definition = (
    appRouter as unknown as { _def?: { procedures?: Record<string, unknown> } }
  )._def;
  return Object.keys(definition?.procedures ?? {});
}

describe("training capability switches", () => {
  it("turns a control on only when its procedure exists", () => {
    expect(capabilitiesFrom(["operator.workspace"])).toEqual({
      describeDrill: false,
      interpretDrill: false,
      archiveDrill: false,
    });
    expect(
      capabilitiesFrom(["operator.trainingDrills.archive"]).archiveDrill,
    ).toBe(true);
  });

  it("every switch that is on is wired: an action calls its procedure", () => {
    const source = readFileSync(
      fileURLToPath(
        new URL("../../app/(next)/(hq)/training/actions.ts", import.meta.url),
      ),
      "utf8",
    );
    const paths = routerPaths();
    expect(paths).toContain("operator.trainingDrills.saveVersion");
    const live = capabilitiesFrom(paths);
    for (const [capability, path] of Object.entries(
      TRAINING_CAPABILITY_PROCEDURES,
    ) as [TrainingCapability, string][]) {
      if (!live[capability]) continue;
      expect(
        source,
        `${capability} is on: an action must call ${path}`,
      ).toContain(`caller.${path}(`);
    }
  });

  it("the describe procedure saves nothing: its action does not revalidate", () => {
    const source = readFileSync(
      fileURLToPath(
        new URL("../../app/(next)/(hq)/training/actions.ts", import.meta.url),
      ),
      "utf8",
    );
    const describeAction = source.slice(
      source.indexOf("export async function describeDrillAction"),
      source.indexOf("export async function setDrillScopeAction"),
    );
    expect(describeAction).toContain("trainingDrills.describe(");
    expect(describeAction).not.toMatch(/saveVersion|archive\(/);
    expect(describeAction).toContain("revalidate: false");
  });
});
