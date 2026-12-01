import { VideoAdminControls } from "@/components/admin/video";
import { ToolPage } from "@/components/admin/tool-page";

export const metadata = { title: "Video and Premium" };

export default function VideoAdminPage() {
  return (
    <ToolPage
      description="Cloudflare live streams, R2 uploads, player usage, complimentary entitlements, and global allowances."
      load={(caller) => caller.admin.videoOverview()}
      path="/admin/video"
      title="Video and Premium"
      what="Video and Premium"
    >
      {(overview) => <VideoAdminControls overview={overview} />}
    </ToolPage>
  );
}
