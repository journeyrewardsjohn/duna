import { Button, OfflineBanner } from "@duna/ui/tideline";
import type { ReactNode } from "react";
import { AccessDeniedState } from "@/lib/access-state";
import { PageHeader } from "../shell/page-header";
import { ShellPage } from "../shell/shell-context";
import { marketingContext } from "./marketing-data";
import {
  canOpenTab,
  type MarketingTab,
  marketingTabs,
} from "./marketing-model";
import { MarketingNav } from "./marketing-nav";

/**
 * A Marketing screen: the one title, its line, the tabs a person may open,
 * Ask Duna's page context, the offline banner, and "You need access" for a
 * tab this person may not open (decided here, on the server, before any of
 * its data is read).
 */
export async function MarketingScreen({
  tab,
  title,
  description,
  actions,
  meta,
  askLabel,
  askStarters,
  crumb,
  back,
  showTabs = true,
  children,
}: {
  readonly tab: MarketingTab;
  readonly title: string;
  readonly description?: ReactNode;
  readonly actions?: ReactNode;
  /** Small facts under the title (chips, counts). */
  readonly meta?: ReactNode;
  readonly askLabel: string;
  readonly askStarters: readonly string[];
  /** A page below a tab's list: its last breadcrumb. */
  readonly crumb?: string;
  readonly back?: { readonly href: string; readonly label: string };
  readonly showTabs?: boolean;
  readonly children: ReactNode;
}) {
  const context = await marketingContext();
  if (context.session.access !== "operator") return null; // the shell says why
  const allowed = canOpenTab(tab, context.scopes);
  const tabs = marketingTabs.filter((entry) =>
    canOpenTab(entry.id, context.scopes),
  );
  const parent = marketingTabs.find((entry) => entry.id === tab)!;
  return (
    <div className="mk">
      <ShellPage
        askLabel={allowed ? askLabel : "Marketing"}
        askStarters={allowed ? askStarters : []}
        crumb={crumb}
        parentHref={crumb ? parent.href : undefined}
      />
      <PageHeader
        actions={allowed ? actions : undefined}
        back={back}
        description={allowed ? description : undefined}
        meta={allowed ? meta : undefined}
        subnav={
          showTabs && tabs.length > 1 ? (
            <MarketingNav
              current={tab}
              items={tabs.map((entry) => ({
                id: entry.id,
                label: entry.label,
                href: entry.href,
              }))}
            />
          ) : undefined
        }
        title={allowed ? title : "Marketing"}
      />
      <OfflineBanner writes="refused" />
      {allowed ? (
        children
      ) : (
        <div className="hqs-state">
          <AccessDeniedState
            action={
              tabs[0] ? (
                <Button href={tabs[0].href} variant="secondary">
                  Open {tabs[0].label}
                </Button>
              ) : undefined
            }
            area={parent.label}
            grantedBy={`an owner of ${context.organization}`}
          />
        </div>
      )}
    </div>
  );
}
