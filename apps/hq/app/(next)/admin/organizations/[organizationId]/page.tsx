import { Button, Chip } from "@duna/ui/tideline";
import { notFound } from "next/navigation";
import { adminRead, getAdminAccess } from "@/components/admin/admin-access";
import { AdminReadState, adminGate } from "@/components/admin/admin-frame";
import { AdminOrganizationDetailView } from "@/components/admin/organization-detail";
import { PageHeader } from "@/components/shell/page-header";

export const metadata = { title: "Organization" };

const consumerOrigin = () =>
  process.env.NEXT_PUBLIC_DUNA_WEB_URL?.replace(/\/$/, "") ??
  process.env.NEXT_PUBLIC_WEB_URL?.replace(/\/$/, "") ??
  "https://duna.coach";

const statusTone = (status: string) =>
  ["healthy", "configured", "connected"].includes(status)
    ? ("positive" as const)
    : status === "attention" || status === "pending"
      ? ("warning" as const)
      : ("neutral" as const);

/**
 * One connected organization for Duna staff: plan, fee, video allowance and
 * private access, with their audited changes. The role is decided on the
 * server before anything is read; the API checks it again on every call.
 */
export default async function AdminOrganizationPage({
  params,
}: {
  readonly params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  const access = await getAdminAccess();
  const gate = adminGate(access, "platform");
  if (gate) return gate;
  const loaded = await adminRead("organization", (caller) =>
    caller.admin.organization({ organizationId }),
  );
  if (loaded.state !== "ok") {
    return (
      <>
        <PageHeader
          back={{ href: "/admin/organizations", label: "All organizations" }}
          title="Organization"
        />
        <AdminReadState
          loaded={loaded}
          retryHref={`/admin/organizations/${organizationId}`}
          what="This organization"
        />
      </>
    );
  }
  const detail = loaded.data;
  if (!detail) notFound();
  const { organization } = detail;
  return (
    <>
      <PageHeader
        actions={
          <Button
            href={`${consumerOrigin()}/clubs/${organization.slug}`}
            rel="noreferrer"
            target="_blank"
            variant="secondary"
          >
            Open public page
          </Button>
        }
        back={{ href: "/admin/organizations", label: "All organizations" }}
        description={`${organization.legalName} · ${organization.timezone}`}
        meta={
          <>
            <Chip>{organization.plan}</Chip>
            <Chip tone={statusTone(organization.stripeStatus)}>
              Payments {organization.stripeStatus}
            </Chip>
          </>
        }
        title={organization.name}
      />
      <div className="adm-tool">
        <AdminOrganizationDetailView
          consumerOrigin={consumerOrigin()}
          detail={detail}
        />
      </div>
    </>
  );
}
