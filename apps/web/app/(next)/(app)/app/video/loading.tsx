import "@/components/player/player.css";
import "@/components/player/video/video.css";

import { SkeletonCard } from "@duna/ui/tideline";

/** The film library loading: its title and a grid of recording cards. */
export default function VideoLibraryLoading() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading your recordings"
      className="pp vd"
      role="status"
    >
      <div className="pp-head">
        <div className="pp-head__text">
          <span className="td-skel pp-skel-line" />
          <span className="td-skel pp-skel-title" />
          <span className="td-skel pp-skel-line" />
        </div>
      </div>
      <div className="vd-grid">
        {[0, 1, 2].map((card) => (
          <SkeletonCard key={card} lines={3} media />
        ))}
      </div>
    </div>
  );
}
