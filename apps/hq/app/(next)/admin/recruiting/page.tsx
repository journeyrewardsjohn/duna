import { hqHref } from "@duna/core/hq-routes";
import { adminRead, getAdminAccess } from "@/components/admin/admin-access";
import { AdminReadState, adminGate } from "@/components/admin/admin-frame";
import { MetricRow } from "@/components/admin/admin-tables";
import { AdminRecruiting } from "@/components/recruiting/admin-recruiting";
import "@/components/recruiting/recruiting.css";
import { PageHeader } from "@/components/shell/page-header";

export const metadata = { title: "Recruiting" };

/**
 * Where a person at Duna confirms that a coach speaks for a college, and
 * approves what the twice-weekly rules check found. Decided on the server
 * before anything is read; the API checks again on every call.
 */
export default async function AdminRecruitingPage() {
  const gate = adminGate(await getAdminAccess(), "platform");
  if (gate) return gate;
  const loaded = await adminRead("recruiting", (caller) =>
    caller.admin.recruiting.overview(),
  );
  const header = (
    <PageHeader
      description="Confirm colleges before they see players, and approve changes to the contact rules."
      title="Recruiting"
    />
  );
  if (loaded.state !== "ok") {
    return (
      <>
        {header}
        <AdminReadState
          loaded={loaded}
          retryHref={hqHref("adminRecruiting")}
          what="Recruiting"
        />
      </>
    );
  }
  const { accounts, proposals, checks } = loaded.data;
  return (
    <>
      {header}
      <MetricRow
        metrics={[
          {
            label: "Colleges to confirm",
            value: String(
              accounts.filter((item) => item.status === "pending").length,
            ),
          },
          {
            label: "Colleges confirmed",
            value: String(
              accounts.filter((item) => item.status === "verified").length,
            ),
          },
          { label: "Rule changes to read", value: String(proposals.length) },
          {
            label: "Checks overdue",
            value: String(checks.filter((item) => item.overdue).length),
          },
        ]}
      />
      <AdminRecruiting data={loaded.data} />
    </>
  );
}
