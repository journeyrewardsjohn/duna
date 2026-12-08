import { ChartSkeleton, Skeleton, SkeletonTable } from "@duna/ui/tideline";

/** Reports while a period loads: the title, the figures row and two charts. */
export function ReportsLoading({
  table = false,
}: {
  readonly table?: boolean;
}) {
  return (
    <div aria-busy="true" className="rp">
      <div className="hqs-page-head">
        <div className="hqs-page-head__row">
          <div className="hqs-page-head__text">
            <Skeleton kind="lines" label="Loading reports" lines={2} />
          </div>
        </div>
      </div>
      {table ? (
        <div className="hqs-section">
          <SkeletonTable />
        </div>
      ) : (
        <>
          <div className="rp-figures rp-skeleton">
            {Array.from({ length: 4 }, (_, index) => (
              <ChartSkeleton key={index} kind="stat" />
            ))}
          </div>
          <div className="rp-grid rp-skeleton">
            {Array.from({ length: 2 }, (_, index) => (
              <div className="hqs-section" key={index}>
                <Skeleton kind="lines" lines={2} />
                <ChartSkeleton />
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
