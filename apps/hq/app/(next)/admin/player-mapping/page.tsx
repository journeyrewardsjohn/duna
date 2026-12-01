import { PlayerMappingPanel } from "@/components/admin/sand-admin";
import { ToolPage } from "@/components/admin/tool-page";

export const metadata = { title: "Player mapping" };

export default async function PlayerMappingPage({
  searchParams,
}: {
  readonly searchParams: Promise<{ q?: string }>;
}) {
  const { q } = await searchParams;
  return (
    <ToolPage
      description="Resolve source profiles to one Duna identity before matches become rating evidence."
      level="super"
      load={async (caller) => {
        const [data, players] = await Promise.all([
          caller.admin.sandData(),
          caller.admin.players({ query: q, limit: 40 }),
        ]);
        return { data, players };
      }}
      path="/admin/player-mapping"
      title="Player mapping"
      what="Player mapping"
    >
      {({ data, players }) => (
        <PlayerMappingPanel data={data} players={players} query={q} />
      )}
    </ToolPage>
  );
}
