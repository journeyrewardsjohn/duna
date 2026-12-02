import "@/components/player/player.css";

import { SkeletonCard } from "@duna/ui/tideline";

/** Tryouts and teams loading: the head and two cards, never a blank screen. */
export default function TeamsLoading() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading tryouts and teams"
      className="pp"
      role="status"
    >
      <div className="pp-head">
        <span className="td-skel pp-skel-title" />
        <span className="td-skel pp-skel-line" />
      </div>
      <SkeletonCard />
      <SkeletonCard />
    </div>
  );
}
