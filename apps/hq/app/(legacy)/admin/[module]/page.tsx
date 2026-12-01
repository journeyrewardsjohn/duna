import { notFound } from "next/navigation";
import { AdminAccessDenied } from "@/components/admin-access-denied";
import { AdminPanel } from "@/components/admin-panels";
import { adminModules, type AdminModule } from "@/components/navigation";
import { AdminShell } from "@/components/admin-shell";
import { getServerCaller } from "@/lib/api";

/** The admin tools still on the older design (a separate package rebuilds them). */
const legacyAdminTools = new Set<string>(["predictions", "video", "vision"]);

export async function generateMetadata({
  params,
}: {
  readonly params: Promise<{ module: string }>;
}) {
  const { module } = await params;
  const item = adminModules.find((entry) => entry.slug === module);
  return { title: item?.label ?? "Admin" };
}

export default async function AdminModulePage({
  params,
}: {
  readonly params: Promise<{ module: string }>;
}) {
  const { module } = await params;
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
    module === "predictions"
      ? caller.admin.predictionMarkets()
      : Promise.resolve(undefined),
  ])
    .then(([overview, video, vision, predictions]) => ({
      overview,
      video,
      vision,
      predictions,
    }))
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
        predictions={result.predictions}
        video={result.video}
        vision={result.vision}
      />
    </AdminShell>
  );
}
