import { OverviewAreaPage } from "@/components/admin/overview-pages";

export const metadata = { title: "Audit log" };

export default function AdminAuditPage() {
  return <OverviewAreaPage area="audit" />;
}
