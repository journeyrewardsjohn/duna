import { adminRead, getAdminAccess } from "@/components/admin/admin-access";
import { AdminReadState, adminGate } from "@/components/admin/admin-frame";
import { MetricRow } from "@/components/admin/admin-tables";
import { FeatureFlags } from "@/components/admin/feature-flags";
import { PageHeader } from "@/components/shell/page-header";

export const metadata = { title: "Feature flags" };

/**
 * Feature flags and the demo dataset. Platform administrators read them;
 * the API lets only a Super Admin change one (`canManage`), and checks
 * again on every call. The role is decided on the server before anything
 * is read.
 */
export default async function FeatureFlagsPage() {
  const access = await getAdminAccess();
  const gate = adminGate(access, "platform");
  if (gate) return gate;
  const loaded = await adminRead("featureFlags", async (caller) => {
    const [collection, organizations, demoData] = await Promise.all([
      caller.admin.featureFlags(),
      caller.admin.organizations(),
      caller.admin.demoData(),
    ]);
    return { collection, organizations, demoData };
  });
  const header = (
    <PageHeader
      description="Kill switches by scope: everywhere, one market or one organization. Every change is written to the audit log with its reason."
      title="Feature flags"
    />
  );
  if (loaded.state !== "ok") {
    return (
      <>
        {header}
        <AdminReadState
          level="platform"
          loaded={loaded}
          retryHref="/admin/flags"
          what="Feature flags"
        />
      </>
    );
  }
  const { collection, organizations, demoData } = loaded.data;
  return (
    <>
      {header}
      <MetricRow
        metrics={[
          { label: "Flags", value: String(collection.flags.length) },
          {
            label: "On",
            value: String(
              collection.flags.filter((flag) => flag.enabled).length,
            ),
          },
          {
            label: "Off",
            value: String(
              collection.flags.filter((flag) => !flag.enabled).length,
            ),
          },
        ]}
      />
      <FeatureFlags
        collection={collection}
        demoData={demoData}
        organizations={organizations}
      />
    </>
  );
}
