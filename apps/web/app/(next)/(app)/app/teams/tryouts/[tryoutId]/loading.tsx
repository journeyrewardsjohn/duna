import "@/components/player/player.css";
import "@/components/player/teams/teams.css";

/** The registration loading: its steps and the summary beside them. */
export default function TryoutLoading() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading the tryout"
      className="pp"
      role="status"
    >
      <span className="td-skel pp-skel-title" />
      <span className="td-skel pp-skel-line" />
      <div className="tm-reg">
        <div className="tm-reg__steps">
          <span className="td-skel pp-skel-tabs" />
          <span className="td-skel pp-skel-tabs" />
          <span className="td-skel pp-skel-tabs" />
        </div>
        <span className="td-skel pp-skel-tabs" />
      </div>
    </div>
  );
}
