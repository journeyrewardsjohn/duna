import "@/components/player/player.css";
import "@/components/player/messages/messages.css";

import { SkeletonCard } from "@duna/ui/tideline";

/** Connect your phone loading: the title, the lead and the form card. */
export default function ConnectPhoneLoading() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading phone messaging"
      className="pp pp--narrow ms-connect"
      role="status"
    >
      <span className="td-skel pp-skel-line" />
      <span className="td-skel pp-skel-title" />
      <span className="td-skel pp-skel-line" />
      <SkeletonCard lines={4} />
    </div>
  );
}
