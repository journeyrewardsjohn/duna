import { SetupNeeded } from "@/components/shell/setup-needed";
import { hqHref } from "@duna/core/hq-routes";
import { buttonClassName, ErrorState } from "@duna/ui/tideline";
import type { Metadata } from "next";
import Link from "next/link";
import { AccessDeniedState } from "@/lib/access-state";
import { PageHeader } from "@/components/shell/page-header";
import { ShellPage } from "@/components/shell/shell-context";
import {
  loadWebsite,
  websiteContext,
  websitePlanTable,
} from "@/components/website/website-data";
import { WebsiteStart } from "@/components/website/website-start";
import { WebsiteStudio } from "@/components/website/website-studio";

export const metadata: Metadata = { title: "Website" };

const askStarters = [
  "Change the headline to: Winter leagues start 6 January",
  "What will change when I publish?",
  "Make the introduction friendlier for families",
];

/**
 * Website (H-WEBSITE, H12): the club's own site, edited directly or by
 * asking Duna, previewed at phone and desktop widths, and published only
 * when an owner presses Publish. Owners and managers edit; only an owner
 * publishes; anyone else sees "You need access".
 */
export default async function WebsitePage({
  searchParams,
}: {
  readonly searchParams: Promise<{
    site?: string;
    new?: string;
    plan?: string;
  }>;
}) {
  const query = await searchParams;
  const context = await websiteContext();
  if (context.session.access !== "operator") return null; // the shell says why
  const shell = <ShellPage askLabel="Website" askStarters={askStarters} />;
  if (!context.permissions.edit) {
    return (
      <div className="ws">
        {shell}
        <PageHeader title="Website" />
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
            area="Website"
            grantedBy={`an owner of ${context.organization}`}
          />
        </div>
      </div>
    );
  }
  const loaded = await loadWebsite(query.site);
  if (loaded.state === "ok" && query.new !== "1") {
    return (
      <>
        {shell}
        <WebsiteStudio planOutcome={query.plan} view={loaded.view} />
      </>
    );
  }
  return (
    <div className="ws">
      {shell}
      <PageHeader
        back={
          loaded.state === "ok"
            ? { href: hqHref("website"), label: "Website" }
            : undefined
        }
        description={
          loaded.state === "empty" || loaded.state === "ok"
            ? `${context.organization}'s own site, edited by asking`
            : undefined
        }
        title={loaded.state === "ok" ? "New website" : "Website"}
      />
      {loaded.state === "ok" || loaded.state === "empty" ? (
        <WebsiteStart
          canCreate={
            context.capabilities.create &&
            (loaded.state === "empty" || loaded.view.canCreateAnother)
          }
          club={context.organization}
          generation={
            loaded.state === "empty"
              ? loaded.generation
              : loaded.view.setup.generation
          }
          plan={websitePlanTable}
        />
      ) : (
        <div className="hqs-state">
          {loaded.state === "denied" ? (
            <AccessDeniedState
              area="Website"
              compact
              grantedBy={`an owner of ${context.organization}`}
            />
          ) : loaded.state === "not-configured" ? (
            <SetupNeeded
              compact
              feature="Website"
              needs="the website service"
            />
          ) : (
            <ErrorState
              action={
                <Link
                  className={buttonClassName({
                    variant: "secondary",
                    size: "sm",
                  })}
                  href={hqHref("website")}
                >
                  Reload
                </Link>
              }
              compact
              message="Something went wrong on our side. Reload to try again; your site and the rest of HQ are unaffected."
              reference={loaded.reference}
              title="Could not load your website"
            />
          )}
        </div>
      )}
    </div>
  );
}
