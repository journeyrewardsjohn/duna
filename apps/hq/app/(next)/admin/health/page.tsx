import { OverviewAreaPage } from "@/components/admin/overview-pages";

export const metadata = { title: "System health" };

export default function AdminHealthPage() {
  return <OverviewAreaPage area="health" />;
}
