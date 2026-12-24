import { usesDemoData } from "@duna/api";
import { onSiteView, type OnSiteView } from "@duna/api/website-workspace";
import {
  websiteWorkspaceDemo,
  websiteWorkspaceDemoIds,
} from "@duna/core/demo/website-workspace";

/** The demo club: its reviewed change, open for anyone who looks around. */
function demoView(code: string): OnSiteView {
  const site = websiteWorkspaceDemo.sites.sites[0]!;
  const change = websiteWorkspaceDemo.changes.find(
    (one) => one.changeId === websiteWorkspaceDemoIds.reviewChange,
  );
  return {
    code,
    club: site.name,
    name: site.name,
    address: site.address ?? "",
    previewOrigin: undefined,
    version: undefined,
    editor: {
      siteId: site.siteId,
      person: "Mara",
      permissions: { edit: true, publish: true },
      change: change as NonNullable<OnSiteView["editor"]>["change"],
      publishing: undefined,
      setup: {
        editor: true,
        hosting: true,
        reader: true,
        uploads: false,
        onSite: false,
      },
      plan: { active: true, creditsAvailable: 1000, changeCredits: 25 },
      uploadFolder: "",
    },
  };
}

export const loadOnSite = async (code: string, token?: string) =>
  usesDemoData() ? demoView(code) : onSiteView(code, token);
