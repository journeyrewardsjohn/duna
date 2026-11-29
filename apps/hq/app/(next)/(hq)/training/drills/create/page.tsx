import { hqHref } from "@duna/core/hq-routes";
import type { Metadata } from "next";
import { DrillEditor } from "@/components/training/drill-editor";
import {
  loadDescribeState,
  loadDrill,
  trainingCapabilities,
  trainingContext,
} from "@/components/training/training-data";
import {
  TrainingBlockState,
  TrainingScreen,
} from "@/components/training/training-screen";

export const metadata: Metadata = { title: "New drill" };

/**
 * A new drill (H-DRILL): describe it to Duna, or draw it on the court.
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
      askStarters={["Describe a serve-receive drill for 4 players"]}
      back={{ href: hqHref("trainingDrills"), label: "Drill library" }}
      crumb={copyOf ? "Copy" : "New drill"}
      description={
        copyOf
          ? `A copy of ${copyOf.title}, private to you until you share it. The original doesn't change.`
          : "Describe it to Duna or draw it on the court. Private to you until you share it with your club or list it in the store."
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
        <DrillEditor
          {...(copyOf ? { copyOf } : {})}
          {...(describe && !copyOf ? { describe } : {})}
          {...(describe && trainingCapabilities().interpretDrill
            ? { interpret: describe }
            : {})}
        />
      ) : null}
    </TrainingScreen>
  );
}
