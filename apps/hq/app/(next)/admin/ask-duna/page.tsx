import { assertAskDunaAdmin } from "@duna/api";
import { AdminDenied } from "@/components/admin/admin-frame";
import { AskDunaOps } from "@/components/admin/ask-duna-ops";
import { PageHeader } from "@/components/shell/page-header";
import { getServerContext } from "@/lib/api";

export const metadata = { title: "Ask Duna operations" };

/**
 * What the agent is doing, and the switches that keep operators in control.
 * Super Admins only: decided on the server before the page loads anything.
 */
export default async function AskDunaAdminPage() {
  const { actor } = await getServerContext();
  try {
    assertAskDunaAdmin(actor);
  } catch {
    return <AdminDenied level="super" />;
  }
  return (
    <>
      <PageHeader
        description="Understand what the agent is doing and keep operators in control."
        title="Ask Duna"
      />
      <div className="adm-tool">
        <AskDunaOps />
      </div>
    </>
  );
}
