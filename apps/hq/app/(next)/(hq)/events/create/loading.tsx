import { Skeleton, SkeletonCard } from "@duna/ui/tideline";

/** The studio while it loads: its title and the first step, as skeletons. */
export default function Loading() {
  return (
    <div aria-busy="true" className="ev">
      <div className="hqs-page-head">
        <div className="hqs-page-head__row">
          <div className="hqs-page-head__text">
            <Skeleton kind="lines" label="Loading the event studio" lines={2} />
          </div>
        </div>
      </div>
      <div aria-label="Loading" role="status">
        <SkeletonCard />
      </div>
    </div>
  );
}
