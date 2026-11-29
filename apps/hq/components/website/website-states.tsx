import { Skeleton, SkeletonListRow } from "@duna/ui/tideline";

/** Website while it loads: the title, the sections list and the preview. */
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
      <div className="ws-studio">
        <div className="ws-pane ws-pane--edit">
          {Array.from({ length: 5 }, (_, index) => (
            <SkeletonListRow key={index} />
          ))}
        </div>
        <div className="ws-pane ws-pane--preview">
          <Skeleton kind="card" />
        </div>
      </div>
    </div>
  );
}
