import "@/components/player/player.css";

import { SkeletonCard } from "@duna/ui/tideline";

/** Recruiting loading: the head, the page's card and the list. */
export default function RecruitingLoading() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading your recruiting page"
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
