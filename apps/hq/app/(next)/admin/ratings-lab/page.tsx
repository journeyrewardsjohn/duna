import { RatingsLabPanel } from "@/components/admin/sand-admin";
import { ToolPage } from "@/components/admin/tool-page";

export const metadata = { title: "Ratings lab" };

export default function RatingsLabPage() {
  return (
    <ToolPage
      description="Measure prediction accuracy and calibration, then version rating parameters safely."
      level="super"
      load={(caller) => caller.admin.sandData()}
      path="/admin/ratings-lab"
      title="Ratings lab"
      what="Ratings lab"
    >
      {(data) => <RatingsLabPanel data={data} />}
    </ToolPage>
  );
}
