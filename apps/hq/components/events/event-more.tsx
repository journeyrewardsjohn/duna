"use client";

import { Icon } from "@duna/ui/icons";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { eventMoreAction } from "@/app/(next)/(hq)/events/live-event-actions";
import {
  ConfirmResults,
  FinishEvent,
  ReopenResults,
  UnpublishEvent,
} from "./event-finish";
import { PublishSchedule } from "./event-publish";
import { MORE_LABEL as LABEL, type EventMoreItem } from "./stage-model";

interface Facts {
  readonly id: string;
  readonly title: string;
  readonly timeZone: string;
}

/**
 * The steps of an event's life that are not its one next action, wherever
 * they are offered beside the stage header: the open event's More menu and
 * a row of the Events list. The dialogs are the stage header's own.
 */
function MoreDialogs({
  facts,
  open,
  onClose,
}: {
  readonly facts: Facts;
  readonly open: EventMoreItem | null;
  readonly onClose: () => void;
}) {
  const control = (item: EventMoreItem) => ({
    open: open === item,
    onOpenChange: (next: boolean) => {
      if (!next) onClose();
    },
  });
  // Only the open dialog is mounted: none reads anything until it is asked.
  switch (open) {
    case "publish-schedule":
      return (
        <PublishSchedule control={control("publish-schedule")} facts={facts} />
      );
    case "finish":
      return <FinishEvent control={control("finish")} facts={facts} />;
    case "confirm":
      return <ConfirmResults control={control("confirm")} facts={facts} />;
    case "reopen":
      return <ReopenResults control={control("reopen")} facts={facts} />;
    case "unpublish":
      return <UnpublishEvent control={control("unpublish")} facts={facts} />;
    default:
      return null;
  }
}

/** The open event's More menu: nothing is drawn when nothing applies. */
export function EventMoreMenu({
  facts,
  items,
}: {
  readonly facts: Facts;
  readonly items: readonly EventMoreItem[];
}) {
  const [open, setOpen] = useState<EventMoreItem | null>(null);
  if (items.length === 0) return null;
  return (
    <>
      <Menu onAction={(value) => setOpen(value as EventMoreItem)}>
        <MenuTrigger
          aria-label={`More for ${facts.title}`}
          iconOnly
          variant="ghost"
        >
          <Icon name="more" />
        </MenuTrigger>
        <MenuContent>
          {items.map((item) => (
            <MenuItem key={item} value={item}>
              {LABEL[item]}
            </MenuItem>
          ))}
        </MenuContent>
      </Menu>
      <MoreDialogs facts={facts} onClose={() => setOpen(null)} open={open} />
    </>
  );
}

type RowLoad =
  | { readonly state: "idle" | "loading" }
  | {
      readonly state: "ready";
      readonly items: readonly EventMoreItem[];
      readonly timeZone: string;
    }
  | { readonly state: "failed"; readonly message: string };

/**
 * A row's menu in the Events list. The list does not know each event's
 * stage, so what applies is asked for when the menu opens (one read of the
 * event, the same one its page makes) and the server decides again when an
 * item is used.
 */
export function EventRowMenu({
  id,
  title,
  href,
}: {
  readonly id: string;
  readonly title: string;
  readonly href: string;
}) {
  const router = useRouter();
  const [load, setLoad] = useState<RowLoad>({ state: "idle" });
  const [open, setOpen] = useState<EventMoreItem | null>(null);
  const read = () => {
    if (load.state === "loading" || load.state === "ready") return;
    setLoad({ state: "loading" });
    void eventMoreAction({ sessionId: id })
      .then((answer) =>
        setLoad(
          answer.ok
            ? { state: "ready", ...answer.data }
            : { state: "failed", message: answer.message },
        ),
      )
      .catch(() =>
        setLoad({
          state: "failed",
          message: "We couldn't reach Duna. Open the menu again to retry.",
        }),
      );
  };
  return (
    <>
      <Menu
        onAction={(value) => {
          if (value === "open") router.push(href);
          else if (value !== "wait") setOpen(value as EventMoreItem);
        }}
        onOpenChange={(next) => {
          if (next) read();
        }}
      >
        <MenuTrigger
          aria-label={`More for ${title}`}
          className="ev-row__more"
          iconOnly
          variant="ghost"
        >
          <Icon name="more" />
        </MenuTrigger>
        <MenuContent>
          <MenuItem value="open">Open event</MenuItem>
          {load.state === "ready" ? (
            load.items.map((item) => (
              <MenuItem key={item} value={item}>
                {LABEL[item]}
              </MenuItem>
            ))
          ) : (
            <MenuItem disabled value="wait">
              {load.state === "failed"
                ? load.message
                : "Checking what this event allows"}
            </MenuItem>
          )}
        </MenuContent>
      </Menu>
      {load.state === "ready" ? (
        <MoreDialogs
          facts={{ id, title, timeZone: load.timeZone }}
          onClose={() => {
            setOpen(null);
            // What the event allows may have changed: ask again next time.
            setLoad({ state: "idle" });
          }}
          open={open}
        />
      ) : null}
    </>
  );
}
