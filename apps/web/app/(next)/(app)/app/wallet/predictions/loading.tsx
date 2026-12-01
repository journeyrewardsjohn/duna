import "@/components/player/player.css";
import "@/components/player/picks/picks.css";

import { SkeletonListRow } from "@duna/ui/tideline";

/** My picks loading: the title, the balance and a few rows. */
export default function MyPicksLoading() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading your picks"
      className="pp pk"
      role="status"
    >
      <div className="pp-head">
        <span className="td-skel pp-skel-title" />
        <span className="td-skel pp-skel-line" />
      </div>
      <span className="td-skel pk-skel-band" />
      <SkeletonListRow />
      <SkeletonListRow />
      <SkeletonListRow />
    </div>
  );
}
