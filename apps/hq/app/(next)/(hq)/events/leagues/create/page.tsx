import { hqHref } from "@duna/core/hq-routes";
import type { Metadata } from "next";
import { AccessDeniedState } from "@/lib/access-state";
import { SeasonForm } from "@/components/leagues/season-form";
import { PageHeader } from "@/components/shell/page-header";
import { getHqSession, hasScope } from "@/components/shell/hq-session";

export const metadata: Metadata = { title: "Create league season" };

/** Create a league season: the shape of the season, saved as a draft. */
export default async function CreateLeaguePage({
  searchParams,
}: {
  readonly searchParams: Promise<{
    readonly title?: string;
    readonly summary?: string;
  }>;
}) {
  const query = await searchParams;
  const session = await getHqSession();
  if (session.access !== "operator") return null;
  if (!hasScope(session, "sessions:write")) {
    return <AccessDeniedState area="Leagues" />;
  }
  return (
    <div className="ev lg">
      <PageHeader
        back={{ href: hqHref("leagues"), label: "Leagues" }}
        description="Saved as a draft. Nothing is public until you open registration."
        title="Create league season"
      />
      <SeasonForm
        initialName={query.title?.slice(0, 120)}
        initialSummary={query.summary?.slice(0, 600)}
        mode="create"
        timeZone={session.organization?.timezone ?? "America/Los_Angeles"}
      />
    </div>
  );
}
