import { getAdminAccess, adminRead } from "@/components/admin/admin-access";
import { AdminReadState, adminGate } from "@/components/admin/admin-frame";
import {
  AuditTable,
  MetricRow,
  OrganizationsTable,
  QueueTable,
  SystemTable,
} from "@/components/admin/admin-tables";
import { PageHeader, PageSection } from "@/components/shell/page-header";

export const metadata = { title: "Network" };

/** Duna Admin home: the network's figures, organizations, open cases, services and recent audit events. */
export default async function AdminHomePage() {
  const access = await getAdminAccess();
  const gate = adminGate(access, "platform");
  if (gate) return gate;
  const loaded = await adminRead("overview", async (caller) => {
    const [overview, organizations] = await Promise.all([
      caller.admin.overview(),
      caller.admin.organizations(),
    ]);
    return { overview, organizations };
  });
  if (loaded.state !== "ok") {
    return (
      <>
        <PageHeader title="Duna network" />
        <AdminReadState loaded={loaded} retryHref="/admin" what="The network" />
      </>
    );
  }
  const { overview, organizations } = loaded.data;
  return (
    <>
      <PageHeader
        description="Clubs, coaches, places, players and families across Duna."
        title="Duna network"
      />
      <MetricRow metrics={overview.metrics} />
      <PageSection id="organizations" title="Organizations">
        <OrganizationsTable organizations={organizations} />
      </PageSection>
      <PageSection id="queue" title="Needs review">
        <QueueTable queues={overview.queues} />
      </PageSection>
      <PageSection
        aside={
          <a className="setup-link" href="/admin/health">
            All services
          </a>
        }
        id="system"
        title="Configuration health"
      >
        <SystemTable system={overview.system} />
      </PageSection>
      <PageSection
        aside={
          <a className="setup-link" href="/admin/audit">
            Full audit log
          </a>
        }
        id="audit"
        title="Recent audit events"
      >
        <AuditTable audit={overview.audit} limit={8} />
      </PageSection>
    </>
  );
}
