"use client";

import { Button, Chip, EmptyState, useConfirm } from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { goBackAction } from "@/app/(next)/(hq)/website/actions";
import type { Version, WebsiteView } from "./website-data";
import { reportFailure, unwrap } from "./website-result";
import { VERSION_KIND, when } from "./website-words";

/**
 * What went live, newest first. An owner can undo the latest version or go
 * back to any earlier one. Both make a new version, change only the club's
 * own files, and leave bookings, people and payments as they are.
 */
export function VersionsList({ view }: { readonly view: WebsiteView }) {
  const router = useRouter();
  const confirm = useConfirm();
  const { site, versions, permissions } = view;
  const busy =
    site.publishing !== undefined && site.publishing.status !== "failed";
  if (!versions.length)
    return (
      <EmptyState
        description="Each time an owner publishes, the version is kept here."
        title="No versions yet"
      />
    );
  const goBack = (version: Version, undo: boolean) =>
    void confirm
      .run({
        tier: "confirm",
        title: undo
          ? `Undo version ${version.version}?`
          : `Go back to version ${version.version}?`,
        description: undo
          ? "The site returns to how it was before this version, in a minute or two."
          : "The site returns to how it looked then, in a minute or two. The versions since are kept, so you can come forward again.",
        affected:
          "Everyone who visits the site sees it. Bookings, people and payments don't change.",
        verb: undo ? "Undo it on the live site" : "Go back on the live site",
        cancelLabel: "Keep the site as it is",
        agentConfirm: undo
          ? `Undoes version ${version.version} of the club's live website`
          : `Puts version ${version.version} of the club's website live again`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await goBackAction(
              {
                siteId: site.siteId,
                ...(undo
                  ? { undoEventId: version.eventId }
                  : { restoreVersion: version.version }),
                confirmed: true,
              },
              idempotencyKey,
            ),
          ),
        success: "On its way. The live site changes in a minute or two",
        report: reportFailure("hq.website.go_back_failed"),
      })
      .then((outcome) => {
        if (outcome.status === "done") router.refresh();
      });
  return (
    <>
      <ol className="ws-rows">
        {versions.map((version, index) => (
          <li className="ws-row" key={version.eventId}>
            <span className="ws-row__text">
              <span className="ws-row__title">
                {version.title ?? VERSION_KIND[version.kind]}
              </span>
              <span className="ws-row__meta">
                {version.liveNow ? <Chip tone="positive">Live</Chip> : null}
                Version {version.version} · {version.actor.displayName} ·{" "}
                <time dateTime={version.occurredAt}>
                  {when(version.occurredAt, view.timeZone)}
                </time>
              </span>
            </span>
            {permissions.publish && versions.length > 1 ? (
              <Button
                disabled={busy}
                onClick={() => goBack(version, index === 0)}
                size="sm"
                variant="ghost"
              >
                {index === 0 ? "Undo" : "Go back to this"}
              </Button>
            ) : null}
          </li>
        ))}
      </ol>
      {confirm.dialog}
    </>
  );
}
