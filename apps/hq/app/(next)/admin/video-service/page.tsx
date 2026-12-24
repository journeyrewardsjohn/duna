import { Chip } from "@duna/ui/tideline";
import { adminRead, getAdminAccess } from "@/components/admin/admin-access";
import { AdminReadState, adminGate } from "@/components/admin/admin-frame";
import { VideoService } from "@/components/admin/video-service";
import { PageHeader } from "@/components/shell/page-header";

export const metadata = { title: "Video service" };

/**
 * The video generation service's connection (VAULT). A Super Admin pastes
 * the service's API key here; it is sealed in Duna Database and no server
 * setting or redeploy is needed.
 *
 * Decided on the server before anything is read, and again by the API on
 * every call: a Super Admin gets the page; a platform admin who is not one
 * is told whether it is connected and nothing else; everyone else is refused.
 */
export default async function VideoServicePage() {
  const access = await getAdminAccess();
  const gate = adminGate(access, "platform");
  if (gate) return gate;
  const header = (
    <PageHeader
      description="The service that makes membership card backgrounds, improved logos and player media. Connect it by pasting the API key copied from console.higgsfield.ai."
      title="Video service"
    />
  );
  if (!access.super) {
    const loaded = await adminRead("videoService.status", (caller) =>
      caller.admin.videoService.status(),
    );
    if (loaded.state !== "ok") {
      return (
        <>
          {header}
          <AdminReadState
            loaded={loaded}
            retryHref="/admin/video-service"
            what="Video service"
          />
        </>
      );
    }
    return (
      <>
        {header}
        <div className="adm-state">
          <p>
            <Chip
              kind="status"
              tone={loaded.data.connected ? "positive" : "attention"}
            >
              {loaded.data.connected ? "Connected" : "Not connected"}
            </Chip>
          </p>
          <p className="adm-quiet">
            A Duna super administrator manages this connection.
          </p>
        </div>
      </>
    );
  }
  const loaded = await adminRead("videoService.detail", (caller) =>
    caller.admin.videoService.detail(),
  );
  if (loaded.state !== "ok") {
    return (
      <>
        {header}
        <AdminReadState
          level="super"
          loaded={loaded}
          retryHref="/admin/video-service"
          what="Video service"
        />
      </>
    );
  }
  return (
    <>
      {header}
      <VideoService detail={loaded.data} />
    </>
  );
}
