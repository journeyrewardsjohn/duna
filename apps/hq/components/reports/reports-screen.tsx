import type { ReportsPeriodKey } from "@duna/api";
import {
  Button,
  buttonClassName,
  ErrorState,
  NotConfigured,
  OfflineBanner,
} from "@duna/ui/tideline";
import Link from "next/link";
import type { ReactNode } from "react";
import { AccessDeniedState } from "@/lib/access-state";
import { PageHeader } from "../shell/page-header";
import { ShellPage } from "../shell/shell-context";
import { ReportsPeriodNav } from "./period-nav";
import { reportsContext, type ReportsLoaded } from "./reports-data";

/**
 * A Reports screen: the one title, its line, the period switch, Ask Duna's
 * page context, the offline banner, and "You need access" for anyone
 * without the reports permission (a front desk or scorekeeper sees the
 * access state, never a crash).
 */
export async function ReportsScreen({
  title,
  description,
  period,
  basePath,
  back,
  actions,
  meta,
  askLabel,
  askStarters,
  crumb,
  children,
}: {
  readonly title: string;
  readonly description?: ReactNode;
  readonly period: ReportsPeriodKey;
  readonly basePath: string;
  readonly back?: { readonly href: string; readonly label: string };
  readonly actions?: ReactNode;
  readonly meta?: ReactNode;
  readonly askLabel: string;
  readonly askStarters: readonly string[];
  readonly crumb?: string;
  readonly children: ReactNode;
}) {
  const { session, organization, canRead } = await reportsContext();
  if (session.access !== "operator") return null; // the shell says why
  if (!canRead) {
    return (
      <div className="rp">
        <ShellPage askLabel="Reports" askStarters={[]} />
        <PageHeader title="Reports" />
        <div className="hqs-state">
          <AccessDeniedState
            action={
              <Link
                className={buttonClassName({ variant: "secondary" })}
                href="/"
              >
                Back to HQ
              </Link>
            }
            area="Reports"
            grantedBy={`an owner of ${organization}`}
          />
        </div>
      </div>
    );
  }
  return (
    <div className="rp">
      <ShellPage
        askLabel={askLabel}
        askStarters={askStarters}
        crumb={crumb}
        parentHref={back?.href}
      />
      <PageHeader
        actions={actions}
        back={back}
        description={description}
        meta={meta}
        subnav={<ReportsPeriodNav basePath={basePath} current={period} />}
        title={title}
      />
      <OfflineBanner />
      {children}
    </div>
  );
}

/** The whole report could not be read: say which way, never show a zero. */
export function ReportsBlockState({
  loaded,
  organization,
  retryHref,
}: {
  readonly loaded: Exclude<ReportsLoaded, { state: "ok" }>;
  readonly organization: string;
  readonly retryHref: string;
}) {
  switch (loaded.state) {
    case "denied":
      return (
        <AccessDeniedState
          area="Reports"
          compact
          grantedBy={`an owner of ${organization}`}
        />
      );
    case "not-configured":
      return (
        <NotConfigured
          compact
          feature="Reports"
          needs="the reports service"
          owner={`an owner of ${organization}`}
        />
      );
    case "error":
      return (
        <ErrorState
          action={
            <Button href={retryHref} size="sm" variant="secondary">
              Reload
            </Button>
          }
          compact
          message="Something went wrong on our side. Reload to try again; the rest of HQ still works."
          reference={loaded.reference}
          title="Could not load the reports"
        />
      );
  }
}
