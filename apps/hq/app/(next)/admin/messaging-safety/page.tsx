import { Notice } from "@duna/ui/tideline";
import { adminRead, getAdminAccess } from "@/components/admin/admin-access";
import { AdminReadState, adminGate } from "@/components/admin/admin-frame";
import { MetricRow } from "@/components/admin/admin-tables";
import { MessageSafetyQueue } from "@/components/admin/message-safety";
import { PageHeader } from "@/components/shell/page-header";

export const metadata = { title: "Message safety" };

/**
 * Held messages involving minors (Super Admin only, decided on the server
 * before anything is read). Screening holds delivery; a person decides.
 */
export default async function MessageSafetyPage() {
  const access = await getAdminAccess();
  const gate = adminGate(access, "super");
  if (gate) return gate;
  const loaded = await adminRead("moderationQueue", (caller) =>
    caller.messaging.moderationQueue(),
  );
  const header = (
    <PageHeader
      description="Review held messages involving minors. Screening holds delivery; it never applies a penalty or decides guilt."
      title="Message safety"
    />
  );
  if (loaded.state !== "ok") {
    return (
      <>
        {header}
        <AdminReadState
          level="super"
          loaded={loaded}
          retryHref="/admin/messaging-safety"
          what="Held messages"
        />
      </>
    );
  }
  const cases = loaded.data;
  return (
    <>
      {header}
      <MetricRow
        metrics={[
          { label: "Open for review", value: String(cases.length) },
          {
            label: "High priority",
            value: String(
              cases.filter(
                (item) =>
                  item.severity === "high" || item.severity === "critical",
              ).length,
            ),
          },
        ]}
      />
      <Notice title="Held until a person decides" tone="info">
        If screening or a required privacy control is unavailable, the message
        stays held. Guardians always get a copy.
      </Notice>
      <MessageSafetyQueue cases={cases} />
    </>
  );
}
