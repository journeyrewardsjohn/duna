import {
  openPreview,
  previewHost,
  startEditing,
  WebsiteRefusal,
} from "@duna/api/website-workspace";
import { hqHref } from "@duna/core/hq-routes";
import { report } from "@duna/observability";
import { buttonClassName, EmptyState } from "@duna/ui/tideline";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/shell/page-header";
import { websiteContext } from "@/components/website/website-data";
import { getServerContext } from "@/lib/api";
import { opensPreviews } from "@/lib/site-preview";

export const metadata: Metadata = {
  title: "Edit on your site",
  referrer: "no-referrer",
};

/**
 * The way from HQ to editing on the club's own site, and where "Sign in to
 * edit" on the site leads. By now HQ knows who this is; the service checks
 * that they may change this site and answers its address with a code that
 * works once. When it can't, this page says why.
 */
export default async function EditOnSitePage({
  searchParams,
}: {
  readonly searchParams: Promise<{
    site?: string;
    change?: string;
    preview?: string;
    path?: string;
  }>;
}) {
  const query = await searchParams;
  const [{ actor }, { demo }] = await Promise.all([
    getServerContext(),
    websiteContext(),
  ]);
  if (!actor) return null; // the shell says why
  let problem = "";
  let url: string | undefined;
  if (demo) problem = "The demo club has no site of its own to edit.";
  else if (!previewHost())
    problem =
      "Editing on your own site isn't set up here yet. You can ask for changes on Website.";
  else
    try {
      const code =
        query.preview ??
        (
          await openPreview(actor, {
            siteId: query.site,
            changeId: query.change,
          })
        ).code;
      ({ url } = await startEditing({
        personId: actor.personId,
        code,
        path: query.path,
      }));
    } catch (error) {
      if (error instanceof WebsiteRefusal) problem = error.message;
      else if ((error as { code?: string }).code === "FORBIDDEN")
        problem =
          "You aren't on this club's team, or you're signed in with another account.";
      else {
        report(error, { event: "hq.website.edit_on_site_failed" });
        problem = "Something went wrong on our side. Try again in a minute.";
      }
    }
  if (url && !(await opensPreviews(url))) {
    url = undefined;
    problem =
      "This site can't open the editor on its own pages yet. You can ask for changes on Website.";
  }
  if (url) redirect(url);
  return (
    <div className="ws">
      <PageHeader title="Website" />
      <div className="hqs-state">
        <EmptyState
          actions={
            <Link
              className={buttonClassName({ variant: "secondary", size: "sm" })}
              href={hqHref("website")}
            >
              Go to Website
            </Link>
          }
          description={problem}
          title="The editor didn't open"
        />
      </div>
    </div>
  );
}
