import { hqHref } from "@duna/core/hq-routes";
import { buttonClassName, EmptyState, ErrorState } from "@duna/ui/tideline";
import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/shell/page-header";
import { ShellPage } from "@/components/shell/shell-context";
import { ChangeView } from "@/components/website/change-view";
import { HowItWorks } from "@/components/website/how-it-works";
import {
  loadChange,
  loadWebsite,
  websiteContext,
} from "@/components/website/website-data";
import { WebsiteHome } from "@/components/website/website-home";
import { AccessDeniedState } from "@/lib/access-state";

export const metadata: Metadata = { title: "Website" };
/** Duna starts on a request right after it is sent (`after` in actions.ts). */
export const maxDuration = 300;

const askStarters = [
  "What's waiting for me on the website?",
  "How do I change a photo on our site?",
  "Can my own AI assistant edit our website?",
];

/**
 * Website: the club's bespoke site. `?change=` opens one change with its
 * conversation and preview. Owners and managers ask for changes; only an
 * owner publishes; anyone else sees "You need access".
 */
export default async function WebsitePage({
  searchParams,
}: {
  readonly searchParams: Promise<{
    site?: string;
    change?: string;
    plan?: string;
  }>;
}) {
  const query = await searchParams;
  const context = await websiteContext();
  if (context.session.access !== "operator") return null; // the shell says why
  const shell = <ShellPage askLabel="Website" askStarters={askStarters} />;
  const opened = !context.permissions.edit
    ? ({ state: "denied" } as const)
    : query.change
      ? await loadChange(query.change)
      : await loadWebsite(query.site);
  if (opened.state === "ok")
    return (
      <>
        {shell}
        {"change" in opened ? (
          <ChangeView
            change={opened.change}
            frame={opened.frame}
            key={opened.change.changeId}
          />
        ) : (
          <WebsiteHome
            planOutcome={query.plan}
            view={
              // The demo club has the plan; `?plan=none` shows it without.
              opened.view.demo && query.plan === "none"
                ? {
                    ...opened.view,
                    plan: { ...opened.view.plan, active: false },
                  }
                : opened.view
            }
          />
        )}
      </>
    );
  const back = (href: string, label: string) => (
    <Link
      className={buttonClassName({ variant: "secondary", size: "sm" })}
      href={href}
    >
      {label}
    </Link>
  );
  return (
    <div className="ws">
      {shell}
      <PageHeader title="Website" />
      <div className="hqs-state">
        {opened.state === "denied" ? (
          <AccessDeniedState
            action={back("/", "Back to HQ")}
            area="Website"
            grantedBy={`an owner of ${context.organization}`}
          />
        ) : opened.state === "empty" ? (
          <>
            <EmptyState
              actions={
                <a
                  className={buttonClassName({ variant: "primary" })}
                  href="mailto:support@duna.coach?subject=A%20website%20for%20our%20club"
                >
                  Ask Duna to build it
                </a>
              }
              description="Duna designs and builds each club's site with them, connected to your events, bookings and payments. Once it is live, you change it here by asking."
              title={`${context.organization} doesn't have a website yet`}
            />
            <HowItWorks address="yourclub.com" club={context.organization} />
          </>
        ) : opened.state === "missing" ? (
          <EmptyState
            actions={back(hqHref("website"), "Back to Website")}
            description="It may belong to another club, or the link is wrong."
            title="That change isn't here"
          />
        ) : (
          <ErrorState
            action={back(hqHref("website"), "Reload")}
            compact
            message="Something went wrong on our side. Reload to try again; your site and the rest of HQ are unaffected."
            reference={opened.reference}
            title="Could not load your website"
          />
        )}
      </div>
    </div>
  );
}
