import { buttonClassName, OfflineBanner } from "@duna/ui/tideline";
import Link from "next/link";
import type { ReactNode } from "react";
import { AccessDeniedState } from "@/lib/access-state";
import { PageHeader } from "../shell/page-header";
import { ShellPage } from "../shell/shell-context";
import { settingsContext } from "./settings-data";
import {
  canOpenSection,
  type SettingsSectionId,
  settingsSections,
} from "./settings-model";
import { SettingsNav } from "./settings-nav";

/**
 * A Settings screen: the one title, its line, Ask Duna's page context, the
 * offline banner, the sections beside the body, and "You need access" for a
 * section this person may not open (decided here, on the server, before any
 * of its data is read).
 */
export async function SettingsScreen({
  section,
  title,
  description,
  actions,
  askLabel,
  askStarters,
  crumb,
  children,
}: {
  readonly section: SettingsSectionId;
  readonly title: string;
  readonly description?: ReactNode;
  readonly actions?: ReactNode;
  readonly askLabel: string;
  readonly askStarters: readonly string[];
  readonly crumb?: string;
  readonly children: ReactNode;
}) {
  const context = await settingsContext();
  if (context.session.access !== "operator") return null; // the shell says why
  const sections = settingsSections(context.scopes);
  const allowed = canOpenSection(section, context.scopes);
  return (
    <div className="st">
      <ShellPage
        askLabel={allowed ? askLabel : "Settings"}
        askStarters={allowed ? askStarters : []}
        crumb={crumb}
        parentHref={crumb ? "/settings" : undefined}
      />
      <PageHeader
        actions={allowed ? actions : undefined}
        description={allowed ? description : undefined}
        title={allowed ? title : "Settings"}
      />
      <OfflineBanner writes="refused" />
      <div className="st-frame">
        <aside className="st-frame__nav">
          <SettingsNav
            current={section}
            items={sections.map((item) => ({
              id: item.id,
              label: item.label,
              href: item.href,
              description: item.description,
            }))}
          />
        </aside>
        <div className="st-frame__body">
          {allowed ? (
            children
          ) : (
            <div className="hqs-state">
              <AccessDeniedState
                action={
                  <Link
                    className={buttonClassName({ variant: "secondary" })}
                    href="/settings"
                  >
                    Back to Settings
                  </Link>
                }
                area={title}
                grantedBy={`an owner of ${context.organization}`}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
