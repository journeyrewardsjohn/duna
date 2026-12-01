import "@/components/live/live.css";

/**
 * My day while it loads: the shape of the answer (the court panel, then the
 * day's rows), never a spinner on a blank page.
 */
export default function Loading() {
  return (
    <div aria-busy="true" className="pp live-app">
      <p className="td-sr" role="status">
        Loading your day
      </p>
      <div aria-hidden="true" className="live-skeleton">
        <span className="td-skel live-skeleton__panel" />
        {[0, 1, 2].map((row) => (
          <span className="td-skel live-skeleton__row" key={row} />
        ))}
      </div>
    </div>
  );
}
