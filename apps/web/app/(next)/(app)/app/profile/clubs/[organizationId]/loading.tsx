import "@/components/player/player.css";

import { SkeletonCard } from "@duna/ui/tideline";

/** The club page loading: the player's panel, the website and the fields. */
export default function ClubProfileLoading() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading the club profile"
      className="pp"
      role="status"
    >
      <SkeletonCard />
      <div className="pp-head">
        <span className="td-skel pp-skel-title" />
        <span className="td-skel pp-skel-line" />
      </div>
      <SkeletonCard />
    </div>
  );
}
