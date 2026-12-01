import { PlayerIntelligenceAdminPanel } from "@/components/admin/player-intelligence";
import { ToolPage } from "@/components/admin/tool-page";

export const metadata = { title: "Player profiles" };

const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const statuses = [
  "all",
  "not-started",
  "review",
  "published",
  "failed",
] as const;

export default async function PlayerIntelligencePage({
  searchParams,
}: {
  readonly searchParams: Promise<{
    q?: string;
    page?: string;
    gender?: string;
    status?: string;
    player?: string;
  }>;
}) {
  const {
    q,
    page: rawPage,
    gender: rawGender,
    status: rawStatus,
    player: rawPlayer,
  } = await searchParams;
  const gender = ["men", "women"].includes(rawGender ?? "")
    ? (rawGender as "men" | "women")
    : undefined;
  const status = statuses.includes(
    (rawStatus ?? "all") as (typeof statuses)[number],
  )
    ? ((rawStatus ?? "all") as (typeof statuses)[number])
    : "all";
  const page = Math.max(1, Number.parseInt(rawPage ?? "1", 10) || 1);
  const player = uuid.test(rawPlayer ?? "") ? rawPlayer : undefined;
  return (
    <ToolPage
      description="Research, review, enrich, and publish the world's leading beach-volleyball player profiles without silently overwriting editorial truth."
      level="super"
      load={async (caller) => {
        const [data, detail] = await Promise.all([
          caller.admin.playerIntelligence({
            page,
            pageSize: 25,
            query: q,
            gender,
            status,
          }),
          player
            ? caller.admin.playerIntelligenceDetail({ personId: player })
            : Promise.resolve(undefined),
        ]);
        return { data, detail };
      }}
      path="/admin/player-intelligence"
      title="Player profiles"
      what="Player profiles"
    >
      {({ data, detail }) => (
        <PlayerIntelligenceAdminPanel
          data={data}
          detail={detail}
          gender={gender}
          query={q}
          status={status}
        />
      )}
    </ToolPage>
  );
}
