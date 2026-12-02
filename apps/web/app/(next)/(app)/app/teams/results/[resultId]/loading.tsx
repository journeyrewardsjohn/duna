import "@/components/player/player.css";

/** A result loading: the shape of the card, never a blank screen. */
export default function ResultLoading() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading your result"
      className="pp pp--narrow"
      role="status"
    >
      <span className="td-skel pp-skel-title" />
      <span className="td-skel pp-skel-line" />
      <span className="td-skel pp-skel-tabs" />
    </div>
  );
}
