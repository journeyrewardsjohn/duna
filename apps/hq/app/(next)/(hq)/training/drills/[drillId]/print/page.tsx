import { hqHref } from "@duna/core/hq-routes";
import { Button } from "@duna/ui/tideline";
import { SceneDiagram } from "@duna/ui/tideline/training-scene";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { drillFacts } from "@/components/training/drill-model";
import { PrintButton } from "@/components/training/print-button";
import { stepCountOf } from "@/components/training/scene-read";
import {
  loadDrill,
  trainingContext,
} from "@/components/training/training-data";
import {
  TrainingBlockState,
  TrainingScreen,
} from "@/components/training/training-screen";

export const metadata: Metadata = { title: "Drill step sheet" };

/**
 * A drill's steps as a printable sheet (H-DRILL): one court drawing per
 * step, from the scene renderer itself, with its words and the coaching
 * points. Replaces the classic studio's AI storyboard image: no image
 * model, nothing leaves the club, and it always matches what plays. Print
 * it, or save it as a PDF from the print dialog to share it.
 */
export default async function DrillPrintPage({
  params,
}: {
  readonly params: Promise<{ drillId: string }>;
}) {
  const { drillId } = await params;
  const context = await trainingContext();
  if (context.session.access !== "operator") return null;
  const drill = context.canWrite ? await loadDrill(drillId) : undefined;
  if (drill?.state === "not-found") notFound();
  const data = drill?.state === "ok" ? drill.data : undefined;
  const scene = data?.scene?.document;
  const steps = scene ? stepCountOf(scene) : 0;
  return (
    <TrainingScreen
      actions={
        <span className="tr-print__tools">
          <Button
            href={hqHref("trainingDrill", { drillId })}
            size="sm"
            variant="ghost"
          >
            Back to the drill
          </Button>
          <PrintButton />
        </span>
      }
      askLabel="Drill step sheet"
      askStarters={[]}
      back={{
        href: hqHref("trainingDrill", { drillId }),
        label: data?.title ?? "Drill",
      }}
      crumb="Step sheet"
      description={data ? drillFacts(data) : undefined}
      needsWrite
      parentHref={hqHref("trainingDrill", { drillId })}
      tab="drills"
      title={data ? `${data.title}: step by step` : "Drill step sheet"}
    >
      {drill === undefined ? null : drill.state !== "ok" || !data ? (
        drill.state !== "ok" ? (
          <TrainingBlockState
            loaded={drill}
            organization={context.organization}
            what="this drill"
          />
        ) : null
      ) : !scene || steps === 0 ? (
        <p className="tr-quiet">
          This drill has no drawing yet. Draw it in the editor to print its
          steps.
        </p>
      ) : (
        <article aria-label="Step sheet" className="tr-print tr-steps-sheet">
          {data.purpose ? <p className="tr-body">{data.purpose}</p> : null}
          <ol className="tr-steps-sheet__steps">
            {Array.from({ length: steps }, (_, index) => (
              <li key={index}>
                <SceneDiagram
                  captions={false}
                  label={`${data.title}, step ${index + 1}`}
                  legend={index === 0}
                  scene={scene}
                  step={index + 1}
                />
              </li>
            ))}
          </ol>
          {data.coachingCues.length > 0 ? (
            <section aria-label="Coaching points">
              <h2 className="tr-h2">Coaching points</h2>
              <ul className="tr-list">
                {data.coachingCues.map((cue) => (
                  <li key={cue}>{cue}</li>
                ))}
              </ul>
            </section>
          ) : null}
        </article>
      )}
    </TrainingScreen>
  );
}
