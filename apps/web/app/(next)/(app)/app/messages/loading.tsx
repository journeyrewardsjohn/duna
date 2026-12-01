import "@/components/player/player.css";
import "@/components/player/messages/messages.css";

import { SkeletonListRow } from "@duna/ui/tideline";

/** Messages loading: the inbox rows beside a conversation's bubbles. */
export default function MessagesLoading() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading your messages"
      className="pp ms"
      data-pane="list"
      role="status"
    >
      <div className="pp-head">
        <div className="pp-head__text">
          <span className="td-skel pp-skel-title" />
          <span className="td-skel pp-skel-line" />
        </div>
      </div>
      <div className="ms-panes">
        <div className="ms-list">
          <span className="td-skel pp-skel-line" />
          {[0, 1, 2, 3, 4].map((row) => (
            <SkeletonListRow avatar key={row} lines={2} />
          ))}
        </div>
        <div className="ms-open">
          <SkeletonListRow avatar lines={1} />
          <div className="ms-messages ms-messages--loading">
            <span className="td-skel ms-skel-bubble" />
            <span className="td-skel ms-skel-bubble ms-skel-bubble--mine" />
            <span className="td-skel ms-skel-bubble" />
          </div>
          <span className="td-skel ms-skel-composer" />
        </div>
      </div>
    </div>
  );
}
