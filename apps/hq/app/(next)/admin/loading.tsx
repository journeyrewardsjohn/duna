import { Skeleton, SkeletonTable } from "@duna/ui/tideline";

export default function AdminLoading() {
  return (
    <div aria-busy="true" className="adm-state">
      <Skeleton kind="lines" label="Loading Duna Admin" lines={2} />
      <SkeletonTable rows={6} />
    </div>
  );
}
