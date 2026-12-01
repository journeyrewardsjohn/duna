import "@/components/player/player.css";
import "@/components/player/video/video.css";

import { SkeletonCard } from "@duna/ui/tideline";

/** A recording loading: the player's frame, then the report's panels. */
export default function VideoDetailLoading() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading the recording"
      className="pp vd"
      role="status"
    >
      <span className="td-skel pp-skel-line" />
      <span className="td-skel pp-skel-title" />
      <span className="td-skel vd-skel-stage" />
      <div className="vd-report__grid">
        <SkeletonCard lines={4} />
        <SkeletonCard lines={4} />
      </div>
    </div>
  );
}
