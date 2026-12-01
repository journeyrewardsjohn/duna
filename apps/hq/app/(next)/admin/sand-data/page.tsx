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
