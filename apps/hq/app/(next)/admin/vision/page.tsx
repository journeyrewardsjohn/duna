import { ToolPage } from "@/components/admin/tool-page";
import { VisionModelAdmin } from "@/components/admin/vision";

export const metadata = { title: "Vision models" };

export default function VisionPage() {
  return (
    <ToolPage
      description="Train on consented match evidence, benchmark exact model bundles, and govern shadow or production promotion on Modal L4."
      load={(caller) => caller.admin.visionOverview()}
      path="/admin/vision"
      title="Vision models"
      what="Vision models"
    >
      {(overview) => <VisionModelAdmin overview={overview} />}
    </ToolPage>
  );
}
