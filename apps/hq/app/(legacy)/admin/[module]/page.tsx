import { notFound, redirect } from "next/navigation";
import { AdminAccessDenied } from "@/components/admin-access-denied";
import { AdminPanel } from "@/components/admin-panels";
import { adminModules, type AdminModule } from "@/components/navigation";
import { AdminShell } from "@/components/admin-shell";
import { getServerCaller } from "@/lib/api";

/** The admin tools still on the older design (a separate package rebuilds them). */
const legacyAdminTools = new Set<string>([
  "player-intelligence",
  "predictions",
  "video",
  "vision",
]);

export async function generateMetadata({
  params,
}: {
  readonly params: Promise<{ module: string }>;
}) {
  const { module } = await params;
  if (module === "profile-merge") return { title: "Player mapping" };
  const item = adminModules.find((entry) => entry.slug === module);
  return { title: item?.label ?? "Admin" };
}

export default async function AdminModulePage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ module: string }>;
  readonly searchParams: Promise<{
    q?: string;
    page?: string;
    gender?: string;
    status?: string;
    player?: string;
  }>;
}) {
  const { module } = await params;
  if (module === "profile-merge")
    redirect("/admin/player-mapping#profile-merge");
  const {
    gender: rawGender,
    page: rawPage,
    player: rawPlayer,
    q,
    status: rawStatus,
  } = await searchParams;
  const gender = ["men", "women"].includes(rawGender ?? "")
    ? (rawGender as "men" | "women")
    : undefined;
  const status = [
    "all",
    "not-started",
    "review",
    "published",
    "failed",
  ].includes(rawStatus ?? "all")
    ? (rawStatus as "all" | "not-started" | "review" | "published" | "failed")
    : "all";
  const page = Math.max(1, Number.parseInt(rawPage ?? "1", 10) || 1);
  const player =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      rawPlayer ?? "",
    )
      ? rawPlayer
      : undefined;
  const item = adminModules.find((entry) => entry.slug === module);
  // The rest of Duna Admin is on the new shell (app/(next)/admin).
  if (!item || !legacyAdminTools.has(module)) notFound();
  const caller = await getServerCaller();
  const result = await Promise.all([
    caller.admin.overview(),
    module === "video"
      ? caller.admin.videoOverview()
      : Promise.resolve(undefined),
    module === "vision"
      ? caller.admin.visionOverview()
      : Promise.resolve(undefined),
    module === "player-intelligence"
      ? caller.admin.playerIntelligence({
          page,
          pageSize: 25,
          query: q,
          gender,
          status,
        })
      : Promise.resolve(undefined),
    module === "player-intelligence" && player
      ? caller.admin.playerIntelligenceDetail({ personId: player })
      : Promise.resolve(undefined),
    module === "predictions"
      ? caller.admin.predictionMarkets()
      : Promise.resolve(undefined),
  ])
    .then(
      ([
        overview,
        video,
        vision,
        playerIntelligence,
        playerIntelligenceDetail,
        predictions,
      ]) => ({
        overview,
        video,
        vision,
        playerIntelligence,
        playerIntelligenceDetail,
        predictions,
      }),
    )
    .catch((error: unknown) => {
      if (
        error instanceof Error &&
        [
          "Platform administration access required",
          "Super Admin access required",
        ].includes(error.message)
      ) {
        return undefined;
      }
      throw error;
    });
  if (!result) return <AdminAccessDenied />;
  return (
    <AdminShell active={module as AdminModule}>
      <AdminPanel
        module={module as AdminModule}
        overview={result.overview}
        video={result.video}
        vision={result.vision}
        playerSearchQuery={q}
        playerIntelligence={result.playerIntelligence}
        playerIntelligenceDetail={result.playerIntelligenceDetail}
        playerIntelligenceGender={gender}
        playerIntelligenceStatus={status}
        predictions={result.predictions}
      />
    </AdminShell>
  );
}
