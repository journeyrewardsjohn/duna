import { SkeletonDetailHeader, SkeletonListRow } from "@duna/ui/tideline";

/** A player match while it loads: its header and the players, as skeletons. */
export default function Loading() {
  return (
    <div aria-busy="true" className="ev">
      <SkeletonDetailHeader />
      <div aria-label="Loading" className="hqs-section" role="status">
        {Array.from({ length: 4 }, (_, index) => (
          <SkeletonListRow key={index} lines={2} />
        ))}
      </div>
    </div>
  );
}
