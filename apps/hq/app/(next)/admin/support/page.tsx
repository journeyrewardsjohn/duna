import { adminRead, getAdminAccess } from "@/components/admin/admin-access";
import { AdminReadState, adminGate } from "@/components/admin/admin-frame";
import { SupportInbox } from "@/components/admin/support-inbox";
import { PageHeader } from "@/components/shell/page-header";

export const metadata = { title: "Duna Support" };

/**
 * Duna Support's inbox (Super Admin only, decided on the server before
 * anything is read). Duna AI reads only the member's own verified data and
 * has no write tools; refunds, cancellations, charges and account changes
 * stay with a person.
 */
export default async function DunaSupportPage({
  searchParams,
}: {
  readonly searchParams: Promise<{ thread?: string }>;
}) {
  const { thread } = await searchParams;
  const access = await getAdminAccess();
  const gate = adminGate(access, "super");
  if (gate) return gate;
  const loaded = await adminRead("supportQueue", (caller) =>
    caller.messaging.supportQueue(),
  );
  const header = (
    <PageHeader
      description="Duna AI answers grounded account questions and hands off anything that needs judgment, a change or a person."
      title="Support inbox"
    />
  );
  if (loaded.state !== "ok") {
    return (
      <>
        {header}
        <AdminReadState
          level="super"
          loaded={loaded}
          retryHref="/admin/support"
          what="Support conversations"
        />
      </>
    );
  }
  return (
    <>
      {header}
      <SupportInbox queue={loaded.data} selectedId={thread} />
    </>
  );
}
