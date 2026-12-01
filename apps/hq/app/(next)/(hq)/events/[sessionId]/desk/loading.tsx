import { Skeleton } from "@duna/ui/tideline";

/** The shape of the desk while it loads. */
export default function EventDeskLoading() {
  return (
    <div className="ev">
      <Skeleton label="Loading the desk" lines={8} />
    </div>
  );
}
