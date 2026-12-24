import {
  RECRUITING_ACTIONS,
  type RecruitingActionStatus,
} from "@duna/core/recruiting";
import { cx } from "../base/cx";
import { Icon } from "../base/icons";
import { actionWords } from "./recruiting-core";

const groups = [
  { id: "message", label: "Messages and calls" },
  { id: "in-person", label: "In person" },
  { id: "visit", label: "Campus visits" },
] as const;
const icons = {
  open: "check",
  closed: "clock",
  check: "policy",
  unknown: "info",
} as const;

export interface ContactActionsProps {
  /** From `recruitingStatus`: what the rules allow on one day. */
  actions: readonly RecruitingActionStatus[];
  /** Leaves the notes out where there is little room. */
  compact?: boolean;
  className?: string;
}

/**
 * What a college may do with a player today, and when the rest opens. Every
 * line has an icon and words; colour only repeats them.
 */
export function ContactActions({
  actions,
  compact = false,
  className,
}: ContactActionsProps) {
  return (
    <div className={cx("td-contact", className)}>
      {groups.map((group) => {
        const rows = RECRUITING_ACTIONS.filter(
          (action) => action.group === group.id,
        ).flatMap((action) => {
          const status = actions.find((item) => item.action === action.value);
          return status ? [{ ...action, status }] : [];
        });
        if (!rows.length) return null;
        return (
          <section className="td-contact__group" key={group.id}>
            <h3 className="td-contact__label">{group.label}</h3>
            <ul className="td-contact__list">
              {rows.map(({ value, label, status }) => (
                <li
                  className="td-contact__row"
                  data-state={status.state}
                  key={value}
                >
                  <span aria-hidden="true" className="td-contact__icon">
                    <Icon name={icons[status.state]} size="sm" />
                  </span>
                  <span className="td-contact__name">{label}</span>
                  <span className="td-contact__state">
                    {actionWords(status)}
                  </span>
                  {status.note && status.because !== "period" && !compact ? (
                    <span className="td-contact__note">{status.note}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
