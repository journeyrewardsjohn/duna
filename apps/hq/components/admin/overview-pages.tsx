import type { AdminOverview } from "@duna/api";
import type { OrganizationSummary } from "@duna/core";
import { PageHeader, PageSection } from "../shell/page-header";
import { adminRead, getAdminAccess } from "./admin-access";
import { AdminReadState, adminGate } from "./admin-frame";
import {
  AuditTable,
  MetricRow,
  OrganizationsTable,
  QueueTable,
  SystemTable,
} from "./admin-tables";
import { GuardianReviews } from "./guardian-review";

/** The admin areas built from the network overview (H-LAST). */
export type OverviewArea =
  "organizations" | "audit" | "health" | "payments" | "ratings" | "trust";

const words: Record<
  OverviewArea,
  {
    readonly title: string;
    readonly description: string;
    readonly path: string;
  }
> = {
  organizations: {
    title: "Organizations",
    description:
      "Every connected club and organization, its plan and Duna Pay state.",
    path: "/admin/organizations",
  },
  audit: {
    title: "Audit log",
    description: "Every recorded change: who, what, the record and the reason.",
    path: "/admin/audit",
  },
  health: {
    title: "System health",
    description:
      "Whether each service Duna depends on is set up and answering.",
    path: "/admin/health",
  },
  payments: {
    title: "Payments",
    description:
      "Paid orders across the network and every payment, refund and payout event.",
    path: "/admin/payments",
  },
  ratings: {
    title: "Ratings",
    description: "Players with a rating, and every rating change on record.",
    path: "/admin/ratings",
  },
  trust: {
    title: "Trust and safety",
    description: "Guardian relationships to verify and open governance cases.",
    path: "/admin/trust",
  },
};

function filtered(area: OverviewArea, audit: AdminOverview["audit"]) {
  if (area === "ratings")
    return audit.filter((event) => event.action.includes("rating"));
  if (area === "payments")
    return audit.filter(
      (event) =>
        event.action.includes("payment") ||
        event.action.includes("refund") ||
        event.action.includes("payout"),
    );
  return audit;
}

/** One overview-backed admin area, refused on the server below the platform role. */
export async function OverviewAreaPage({
  area,
}: {
  readonly area: OverviewArea;
}) {
  const access = await getAdminAccess();
  const gate = adminGate(access, "platform");
  if (gate) return gate;
  const copy = words[area];
  const loaded = await adminRead(area, async (caller) => {
    const [overview, organizations, guardianReviews] = await Promise.all([
      caller.admin.overview(),
      area === "organizations"
        ? caller.admin.organizations()
        : Promise.resolve([] as OrganizationSummary[]),
      area === "trust" ? caller.admin.guardianships() : Promise.resolve([]),
    ]);
    return { overview, organizations, guardianReviews };
  });
  if (loaded.state !== "ok") {
    return (
      <>
        <PageHeader title={copy.title} />
        <AdminReadState
          loaded={loaded}
          retryHref={copy.path}
          what={copy.title}
        />
      </>
    );
  }
  const { overview, organizations, guardianReviews } = loaded.data;
  const metric = (label: string) =>
    overview.metrics.filter((item) => item.label === label);
  return (
    <>
      <PageHeader description={copy.description} title={copy.title} />
      {area === "organizations" ? (
        <OrganizationsTable organizations={organizations} />
      ) : null}
      {area === "audit" ? <AuditTable audit={overview.audit} /> : null}
      {area === "health" ? <SystemTable system={overview.system} /> : null}
      {area === "payments" || area === "ratings" ? (
        <>
          <MetricRow
            metrics={metric(
              area === "payments" ? "Platform GMV" : "Rated players",
            )}
          />
          {area === "payments" ? (
            <p className="setup-quiet">
              Processor balances, fees and payout timing are not estimated here.
            </p>
          ) : null}
          <PageSection
            id="events"
            title={area === "payments" ? "Payment events" : "Rating events"}
          >
            <AuditTable audit={filtered(area, overview.audit)} />
          </PageSection>
        </>
      ) : null}
      {area === "trust" ? (
        <>
          <PageSection id="guardians" title="Guardian verification">
            <GuardianReviews reviews={guardianReviews} />
          </PageSection>
          <PageSection id="queue" title="Open cases">
            <QueueTable queues={overview.queues} />
          </PageSection>
        </>
      ) : null}
    </>
  );
}
