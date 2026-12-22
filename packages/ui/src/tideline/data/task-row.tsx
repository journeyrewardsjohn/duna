"use client";

import { type ReactNode, useEffect, useState } from "react";
import { cx } from "../base/cx";
import { Icon } from "../base/icons";
import { Button } from "../button/button";
import type { ButtonVariant } from "../button/button-style";

export interface TaskAction {
  label: string;
  /** Runs the action. A returned Promise shows the button's loader. */
  run: () => void | Promise<void>;
  /** What happened, shown in place of the buttons: "Jordan is in." */
  done?: string;
  variant?: ButtonVariant;
}

export interface TaskRowProps {
  /** An avatar for a person's request, otherwise an icon. */
  leading: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
  /** The first is the primary action; at most three. */
  actions: readonly TaskAction[];
  /** Called once the row has said what happened and left. */
  onResolved?: () => void;
  className?: string;
}

type Phase = "open" | "done" | "leaving";

/**
 * Something that needs the operator ("Needs you"): who or what, why, and
 * the action that settles it, right in the row. An action with a `done`
 * line warms the row and says what happened, then the row leaves (Cross);
 * a person never has to open a page to clear a task.
 */
export function TaskRow({
  leading,
  title,
  detail,
  actions,
  onResolved,
  className,
}: TaskRowProps) {
  const [phase, setPhase] = useState<Phase>("open");
  const [doneText, setDoneText] = useState("");

  useEffect(() => {
    if (phase === "done") {
      const timer = setTimeout(() => setPhase("leaving"), 1800);
      return () => clearTimeout(timer);
    }
    if (phase === "leaving") {
      const timer = setTimeout(() => onResolved?.(), 320);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [phase, onResolved]);

  return (
    <li className={cx("td-task", `td-task--${phase}`, className)}>
      <span className="td-task__lead">{leading}</span>
      <div className="td-task__body">
        <span className="td-task__title">{title}</span>
        {detail ? <span className="td-task__detail">{detail}</span> : null}
        {phase === "open" ? (
          <span className="td-task__actions">
            {actions.slice(0, 3).map((action, index) => (
              <Button
                key={action.label}
                onClick={async () => {
                  await action.run();
                  if (action.done) {
                    setDoneText(action.done);
                    setPhase("done");
                  } else {
                    setPhase("leaving");
                  }
                }}
                size="sm"
                variant={
                  action.variant ?? (index === 0 ? "primary" : "secondary")
                }
              >
                {action.label}
              </Button>
            ))}
          </span>
        ) : (
          <span aria-live="polite" className="td-task__done" role="status">
            <Icon name="check" size="inline" />
            {doneText}
          </span>
        )}
      </div>
    </li>
  );
}

export interface TaskListProps {
  label: string;
  /** Shown when the list is empty: "Nothing needs you right now." */
  empty?: ReactNode;
  children?: ReactNode;
  className?: string;
}

/** The list a set of `TaskRow`s sits in, with its all-clear state. */
export function TaskList({ label, empty, children, className }: TaskListProps) {
  const hasRows = Array.isArray(children)
    ? children.some(Boolean)
    : Boolean(children);
  if (!hasRows) {
    return (
      <div className={cx("td-tasks-clear", className)} role="status">
        <Icon name="success" size="control" />
        <span>{empty ?? "All clear."}</span>
      </div>
    );
  }
  return (
    <ul aria-label={label} className={cx("td-tasks", className)}>
      {children}
    </ul>
  );
}
