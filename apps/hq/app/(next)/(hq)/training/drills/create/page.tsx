import { hqHref } from "@duna/core/hq-routes";
import type { Metadata } from "next";
import { DrillBuilder } from "@/components/training/drill-builder";
import {
  loadDescribeState,
  loadDrill,
  trainingContext,
} from "@/components/training/training-data";
import {
  TrainingBlockState,
  TrainingScreen,
} from "@/components/training/training-screen";

export const metadata: Metadata = { title: "New drill" };

/** Duna reads, designs and checks a drill in one request. */
export const maxDuration = 300;

/**
 * A new drill (H-DRILL): describe it and Duna builds it.
 * `?copy=<drillId>` starts from a copy of another drill (Duplicate).
 */
export default async function NewDrillPage({
  searchParams,
}: {
  readonly searchParams: Promise<{ copy?: string }>;
}) {
  const { copy } = await searchParams;
  const context = await trainingContext();
  const [describe, source] = context.canWrite
    ? await Promise.all([
        loadDescribeState(),
        copy ? loadDrill(copy) : undefined,
      ])
    : [undefined, undefined];
  const copyOf =
    source?.state === "ok" && !source.data.purchased ? source.data : undefined;
  return (
    <TrainingScreen
      askLabel="New drill"
      askStarters={[]}
      back={{ href: hqHref("trainingDrills"), label: "Drill library" }}
      crumb={copyOf ? "Copy" : "New drill"}
      description={
        copyOf
          ? `A copy of ${copyOf.title}, private to you until you share it. The original doesn't change.`
          : "Describe it and Duna builds it: the steps, players, intensity, touches and how it scales. Private to you until you share it with your club or list it in the store."
      }
      needsWrite
      parentHref={hqHref("trainingDrills")}
      tab="drills"
      title={copyOf ? `Copy ${copyOf.title}` : "New drill"}
    >
      {source && source.state !== "ok" ? (
        <TrainingBlockState
          loaded={source}
          organization={context.organization}
          what="the drill to copy"
        />
      ) : null}
      {context.canWrite ? (
        <DrillBuilder
          demo={describe?.demo ?? false}
          {...(copyOf ? { existing: copyOf, mode: "copy" as const } : {})}
          state={describe?.state ?? "missing"}
        />
      ) : null}
    </TrainingScreen>
  );
}
