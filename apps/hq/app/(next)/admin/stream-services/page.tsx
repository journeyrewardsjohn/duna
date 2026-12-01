import { adminRead, getAdminAccess } from "@/components/admin/admin-access";
import { AdminReadState, adminGate } from "@/components/admin/admin-frame";
import { MetricRow } from "@/components/admin/admin-tables";
import { StreamServices } from "@/components/admin/stream-services";
import { PageHeader } from "@/components/shell/page-header";

export const metadata = { title: "Stream services" };

/**
 * The services a pasted live-stream link may come from (Super Admin only,
 * decided on the server before anything is read; the API checks again on
 * every call). A link from any other site is refused.
 */
export default async function StreamServicesPage() {
  const access = await getAdminAccess();
  const gate = adminGate(access, "super");
  if (gate) return gate;
  const loaded = await adminRead("streamHosts", (caller) =>
    caller.admin.streamHosts.list(),
  );
  const header = (
    <PageHeader
      description="The services a pasted live-stream link may come from. A link from any other site is refused, with these services named."
      title="Stream services"
    />
  );
  if (loaded.state !== "ok") {
    return (
      <>
        {header}
        <AdminReadState
          level="super"
          loaded={loaded}
          retryHref="/admin/stream-services"
          what="Stream services"
        />
      </>
    );
  }
  const { items, services } = loaded.data;
  return (
    <>
      {header}
      <MetricRow
        metrics={[
          { label: "Accepted services", value: String(services.length) },
          {
            label: "Hosts on",
            value: String(items.filter((item) => item.active).length),
          },
          {
            label: "Hosts off",
            value: String(items.filter((item) => !item.active).length),
          },
        ]}
      />
      <StreamServices items={items} />
    </>
  );
}
