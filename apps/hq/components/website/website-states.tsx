import { Skeleton, SkeletonListRow } from "@duna/ui/tideline";

/** Website while it loads: the title, the prompt box and the changes. */
export function WebsiteLoading() {
  return (
    <div aria-busy="true" className="ws">
      <div className="hqs-page-head">
        <div className="hqs-page-head__row">
          <div className="hqs-page-head__text">
            <Skeleton kind="lines" label="Loading your website" lines={2} />
          </div>
        </div>
      </div>
      <div className="ws-hero">
        <Skeleton kind="card" />
      </div>
      <div className="ws-rows">
        {Array.from({ length: 4 }, (_, index) => (
          <SkeletonListRow key={index} />
        ))}
      </div>
    </div>
  );
}
