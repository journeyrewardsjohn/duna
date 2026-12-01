import "@/components/player/player.css";
import "@/components/player/health/health.css";

import { SkeletonCard, SkeletonListRow } from "@duna/ui/tideline";

/** Health loading: the title, the answer, three signals and the check-in. */
export default function HealthLoading() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading your readiness"
      className="pp hl"
      role="status"
    >
      <div className="pp-head">
        <span className="td-skel pp-skel-title" />
        <span className="td-skel pp-skel-line" />
      </div>
      <span className="td-skel hl-skel-hero" />
      <div className="hl-signals">
        <SkeletonCard />
        <SkeletonCard />
        <SkeletonCard />
      </div>
      <SkeletonCard />
      <SkeletonListRow />
      <SkeletonListRow />
    </div>
  );
}
