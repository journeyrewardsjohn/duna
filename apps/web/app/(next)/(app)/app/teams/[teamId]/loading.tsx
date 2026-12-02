import "@/components/player/player.css";

import { SkeletonCard } from "@duna/ui/tideline";

/** A team page loading: the head and the roster's shape. */
export default function TeamLoading() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading your team"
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
