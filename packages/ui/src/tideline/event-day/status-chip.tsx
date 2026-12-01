import type { ReactNode } from "react";
import { cx } from "../base/cx";
import { Chip, type TidelineTone } from "../surfaces/surfaces";
import {
  type StatusTone,
  type SyncNoteOptions,
  type SyncState,
  syncNote,
} from "./event-day-core";

const chipTone: Record<StatusTone, TidelineTone | "neutral"> = {
  neutral: "neutral",
  live: "live",
  ok: "positive",
  warn: "warning",
};

export interface StatusChipProps {
  /**
   * `live` is play in progress and nothing else (it is the only Solar);
   * `ok` is a good outcome; `warn` needs a look; `neutral` is everything else.
   */
  tone?: StatusTone;
  /** `sm` sits inside a court card or a table cell. */
  size?: "md" | "sm";
  className?: string;
  /** The state in words. A status chip is never a bare dot or a colour. */
  children: ReactNode;
}

/**
 * A state in words: "Live, set 2", "Won 21, 17", "Up next", "Running 12 min
 * behind". The Tideline `Chip` in its status kind, as a pill. Only the live
 * tone carries a dot.
 */
export function StatusChip({
  tone = "neutral",
  size = "md",
  className,
  children,
}: StatusChipProps) {
  return (
    <Chip
      className={cx(
        "td-statuschip",
        size === "sm" && "td-statuschip--sm",
        className,
      )}
      kind="status"
      tone={chipTone[tone]}
    >
      {children}
    </Chip>
  );
}

export interface SyncStatusProps extends SyncNoteOptions {
  state: SyncState;
  /** One action beside the words: Undo after a save, Try again after a failure. */
  action?: ReactNode;
  className?: string;
}

/**
 * The words for a part's state, said in place: "Updating", "Saved",
 * "Offline. Showing 10:32 AM", "Could not load". Renders nothing for
 * `ready`, `loading` and `changed`, which are shown another way.
 */
export function SyncStatus({
  state,
  action,
  className,
  ...options
}: SyncStatusProps) {
  const note = syncNote(state, options);
  if (!note) return null;
  return (
    <span
      className={cx("td-sync", className)}
      role={note.urgent ? "alert" : "status"}
    >
      <StatusChip tone={note.tone}>{note.text}</StatusChip>
      {action}
    </span>
  );
}
