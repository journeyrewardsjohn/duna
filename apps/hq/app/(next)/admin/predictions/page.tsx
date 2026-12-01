import { PredictionAdminControls } from "@/components/admin/predictions";
import { ToolPage } from "@/components/admin/tool-page";

export const metadata = { title: "Predictions" };

export default function PredictionsPage() {
  return (
    <ToolPage
      description="Track credits-only markets, public handles, order state, versioned rules, and verified settlement."
      load={(caller) => caller.admin.predictionMarkets()}
      path="/admin/predictions"
      title="Predictions"
      what="Predictions"
    >
      {(overview) => <PredictionAdminControls overview={overview} />}
    </ToolPage>
  );
}
