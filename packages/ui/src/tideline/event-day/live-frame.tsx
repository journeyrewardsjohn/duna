"use client";

import type { ComponentProps, ReactNode } from "react";
import { cx } from "../base/cx";
import { Button } from "../button/button";
import { LoadingBoundary } from "../loaders/feedback";
import { Skeleton } from "../loaders/loaders";
import {
  SKELETON_DELAY_MS,
  SKELETON_HOLD_MS,
  type SyncNoteOptions,
  type SyncState,
} from "./event-day-core";
import { SyncStatus } from "./status-chip";

export interface UpdatingLineProps extends Omit<
  ComponentProps<"span">,
  "children"
> {
  /** Whether fresh data is on its way. The line keeps its 2 px either way. */
  active?: boolean;
  /** Read by screen readers while the line shows. */
  label?: string;
}

/**
 * The growing line: fresh data is on its way and the old value stays
 * readable underneath. It grows from the left like the net and fades at the
 * end. It reserves its height, so nothing moves when it appears.
 */
export function UpdatingLine({
  active = true,
  label = "Updating",
  className,
  ...props
}: UpdatingLineProps) {
  return (
    <span
      className={cx("td-updating", className)}
      data-active={active ? "" : undefined}
      role="status"
      {...props}
    >
      {active ? (
        <>
          <span aria-hidden="true" className="td-updating__line" />
          <span className="td-sr">{label}</span>
        </>
      ) : null}
    </span>
  );
}

export interface LiveFrameProps
  extends SyncNoteOptions, Omit<ComponentProps<"div">, "children"> {
  /** What the part is doing with its data. Default `ready`. */
  state?: SyncState;
  /** The placeholder in the shape of the content. Default: three lines. */
  skeleton?: ReactNode;
  /** Read once by screen readers while the skeleton shows. */
  loadingLabel?: string;
  /** Shows "Try again" beside a failure. */
  onRetry?: () => void;
  /** Shows "Undo" beside a save. */
  onUndo?: () => void;
  children: ReactNode;
}

/**
 * The six states, the same way everywhere. `loading` swaps the content for
 * its skeleton after 250 ms and holds it 400 ms; `updating` draws the
 * growing line over content that stays readable; `saved`, `offline` and
 * `failed` are said in words under the content, which stays on screen;
 * `changed` is shown by the part itself (a rolled digit, a warmed row).
 */
export function LiveFrame({
  state = "ready",
  skeleton,
  loadingLabel = "Loading",
  onRetry,
  onUndo,
  asOf,
  savedText,
  failedText,
  reference,
  className,
  children,
  ...props
}: LiveFrameProps) {
  const action =
    state === "failed" && onRetry ? (
      <Button onClick={onRetry} size="sm" variant="secondary">
        Try again
      </Button>
    ) : state === "saved" && onUndo ? (
      <Button onClick={onUndo} size="sm" variant="ghost">
        Undo
      </Button>
    ) : null;
  return (
    <div
      aria-busy={state === "loading" || state === "updating" || undefined}
      className={cx("td-liveframe", className)}
      data-state={state}
      {...props}
    >
      <UpdatingLine active={state === "updating"} />
      <LoadingBoundary
        delayMs={SKELETON_DELAY_MS}
        fallback={skeleton ?? <Skeleton label={loadingLabel} lines={3} />}
        loading={state === "loading"}
        minDurationMs={SKELETON_HOLD_MS}
      >
        {children}
      </LoadingBoundary>
      <SyncStatus
        action={action}
        asOf={asOf}
        className="td-liveframe__note"
        failedText={failedText}
        reference={reference}
        savedText={savedText}
        state={state}
      />
    </div>
  );
}
