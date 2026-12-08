import { MatchResultsPanel } from "@/components/admin/match-results-admin";
import { ToolPage } from "@/components/admin/tool-page";

export const metadata = { title: "Match results" };

export default async function MatchResultsPage({
  searchParams,
}: {
  readonly searchParams: Promise<{ q?: string }>;
}) {
  const { q } = await searchParams;
  const query = q?.trim() ?? "";
  return (
    <ToolPage
      description="Correct or void the result of any match and see the Duna Rating effect before it is saved."
      level="super"
      load={async (caller) =>
        query.length >= 2 ? caller.admin.matches.find({ query, limit: 20 }) : []
      }
      path="/admin/match-results"
      title="Match results"
      what="Match results"
    >
      {(matches) => <MatchResultsPanel matches={matches} query={query} />}
    </ToolPage>
  );
}
