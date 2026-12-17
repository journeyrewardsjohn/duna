import { ProResultsDesk } from "@/components/admin/pro-results-desk";
import {
  SandDataPanel,
  type SandDataTool,
} from "@/components/admin/sand-admin";
import { ToolPage } from "@/components/admin/tool-page";

export const metadata = { title: "Sand data" };

const tools = new Set<SandDataTool>(["overview", "sources", "reviews"]);

export default async function SandDataPage({
  searchParams,
}: {
  readonly searchParams: Promise<{ tool?: string }>;
}) {
  const { tool } = await searchParams;
  if (tool === "pro-results") {
    // Its own lean read: counts, queues and the auto-approval log only.
    return (
      <ToolPage
        description="FIVB, AVP and BVBInfo results reaching player histories and ratings, and the few decisions left for a person."
        level="super"
        load={(caller) => caller.admin.proResults()}
        path="/admin/sand-data?tool=pro-results"
        title="Sand data"
        what="Pro results"
      >
        {(data) => <ProResultsDesk data={data} />}
      </ToolPage>
    );
  }
  return (
    <ToolPage
      description="VolleyballLife, BVBInfo, FIVB, and world-ranking evidence in one staged pipeline."
      level="super"
      load={(caller) => caller.admin.sandData()}
      path="/admin/sand-data"
      title="Sand data"
      what="Sand data"
    >
      {(data) => (
        <SandDataPanel
          data={data}
          tool={
            tools.has(tool as SandDataTool) ? (tool as SandDataTool) : undefined
          }
        />
      )}
    </ToolPage>
  );
}
