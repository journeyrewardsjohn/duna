import {
  ProfessionalTourAdminPanel,
  type ProfessionalTourTool,
} from "@/components/admin/pro-tour-admin";
import { ToolPage } from "@/components/admin/tool-page";

export const metadata = { title: "Pro tour" };

const tools = new Set<ProfessionalTourTool>([
  "overview",
  "events",
  "editorial",
  "research",
  "schedule",
  "broadcasts",
  "rosters",
  "mappings",
  "sources",
]);

export default async function ProTourPage({
  searchParams,
}: {
  readonly searchParams: Promise<{ tool?: string; event?: string; q?: string }>;
}) {
  const { tool, event, q } = await searchParams;
  return (
    <ToolPage
      description="Manage synced FIVB and AVP events, broadcast destinations, seasonal teams, substitutions, and player identity mappings."
      level="super"
      load={async (caller) => {
        const [data, players] = await Promise.all([
          caller.admin.sandData(),
          caller.admin.players({ query: q, limit: 40 }),
        ]);
        return { data, players };
      }}
      path="/admin/pro-tour"
      title="Pro tour"
      what="Pro tour"
    >
      {({ data, players }) => (
        <ProfessionalTourAdminPanel
          data={data}
          initialEventId={event}
          players={players}
          tool={
            tools.has(tool as ProfessionalTourTool)
              ? (tool as ProfessionalTourTool)
              : undefined
          }
        />
      )}
    </ToolPage>
  );
}
