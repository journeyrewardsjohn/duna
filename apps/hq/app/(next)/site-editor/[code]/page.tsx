import { sitePath } from "@duna/api/website-workspace";
import type { Metadata } from "next";
import { OnSiteEditor } from "@/components/site-editor/on-site-editor";
import { loadOnSite } from "@/components/site-editor/on-site-data";

export const metadata: Metadata = {
  title: "Ask Duna",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

/**
 * What a club's site shows for `/page?preview=code`: the unpublished version
 * and, for an owner or manager who signed in, Ask Duna beside it. HQ's
 * sign-in isn't read here (see lib/public-routes.ts).
 */
export default async function SiteEditorPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ code: string }>;
  readonly searchParams: Promise<{ path?: string }>;
}) {
  const [{ code }, { path }] = await Promise.all([params, searchParams]);
  return (
    <OnSiteEditor
      code={code}
      path={sitePath(path)}
      view={await loadOnSite(code)}
    />
  );
}
