"use client";

import { Button, Chip, EmptyState } from "@duna/ui/tideline";
import type { ChangeStatus, WebsiteChange, WebsiteView } from "./website-view";

const STATUS: Record<
  ChangeStatus,
  {
    label: string;
    tone: "neutral" | "positive" | "attention" | "warning" | "info";
  }
> = {
  unpublished: { label: "Not published", tone: "attention" },
  live: { label: "Live", tone: "positive" },
  publishing: { label: "Publishing", tone: "info" },
  earlier: { label: "Earlier version", tone: "neutral" },
  working: { label: "Duna is working", tone: "info" },
  failed: { label: "Didn't finish", tone: "warning" },
  discarded: { label: "Discarded", tone: "neutral" },
};

const when = (iso: string) =>
  new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));

/**
 * The site's changes, newest first: what was asked or edited, by Duna or by
 * hand, and where each stands. Any built version can be previewed; an
 * unpublished one can be undone (with everything after it); an owner can
 * make an earlier version live again, after the same confirmation as
 * Publish.
 */
export function ChangesList({
  view,
  previewing,
  onPreview,
  onUndo,
  onRestore,
}: {
  readonly view: WebsiteView;
  readonly previewing?: string;
  readonly onPreview: (change: WebsiteChange) => void;
  readonly onUndo: (change: WebsiteChange) => void;
  readonly onRestore: (change: WebsiteChange) => void;
}) {
  if (!view.changes.length)
    return (
      <EmptyState
        description="Edits you save and changes Duna makes appear here, with what is live."
        title="No changes yet"
      />
    );
  return (
    <ol className="ws-changes">
      {view.changes.map((change) => {
        const status = STATUS[change.status];
        return (
          <li
            className="ws-change"
            data-previewing={previewing === change.id || undefined}
            key={change.id}
          >
            <div className="ws-change__text">
              <p className="ws-change__title">
                {change.summary && change.summary !== change.request
                  ? change.summary
                  : change.request}
              </p>
              <p className="ws-change__meta">
                <Chip tone={status.tone}>{status.label}</Chip>
                <span>
                  {change.origin === "hand"
                    ? "Edited by hand"
                    : change.origin === "start"
                      ? "Starting page"
                      : "Asked of Duna"}
                  {" · "}
                  <time dateTime={change.createdAt}>
                    {when(change.createdAt)}
                  </time>
                </span>
              </p>
              {change.origin === "duna" &&
              change.summary &&
              change.summary !== change.request ? (
                <p className="ws-change__ask">“{change.request}”</p>
              ) : null}
              {change.status === "failed" ? (
                <p className="ws-change__ask">
                  {change.error ??
                    "Duna couldn't finish this change. Nothing changed and no credits were used."}
                </p>
              ) : null}
            </div>
            <div className="ws-change__actions">
              {change.document ? (
                <Button
                  aria-pressed={previewing === change.id}
                  onClick={() => onPreview(change)}
                  size="sm"
                  variant="ghost"
                >
                  Preview
                </Button>
              ) : null}
              {change.status === "unpublished" && view.capabilities.discard ? (
                <Button
                  onClick={() => onUndo(change)}
                  size="sm"
                  variant="ghost"
                >
                  Undo
                </Button>
              ) : null}
              {change.status === "earlier" &&
              change.document &&
              view.permissions.publish &&
              view.capabilities.publish ? (
                <Button
                  onClick={() => onRestore(change)}
                  size="sm"
                  variant="ghost"
                >
                  Make live again
                </Button>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
