"use client";

/**
 * "How shared payment works" / "How open matches work": Duna's own rule
 * words (`sharedBookingRules()`, the same source as `/help/shared-bookings`)
 * for one section, in a dialog, with a link to the full page. No rule is
 * written here.
 */
import {
  SHARED_BOOKING_DEFAULTS,
  SHARED_BOOKING_RULES_PATH,
  sharedBookingRules,
  type RuleSection,
  type SharedBookingSettings,
} from "@duna/core";
import { Icon } from "@duna/ui/icons";
import {
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
} from "@duna/ui/tideline";
import { useState } from "react";
import "./shared.css";

export function RulesLink({
  section,
  label,
  graceHours,
  settings,
}: {
  readonly section: RuleSection["id"];
  /** "How shared payment works". */
  readonly label: string;
  /** The club's own grace period, when the server sent it. */
  readonly graceHours?: number;
  /** The club's own values, when the server sent them. */
  readonly settings?: Partial<SharedBookingSettings>;
}) {
  const [open, setOpen] = useState(false);
  const rules = sharedBookingRules({
    ...SHARED_BOOKING_DEFAULTS,
    ...settings,
    ...(graceHours === undefined ? {} : { graceHours }),
  }).find((entry) => entry.id === section);
  if (!rules) return null;
  return (
    <>
      <button
        aria-haspopup="dialog"
        className="sb-link"
        onClick={() => setOpen(true)}
        type="button"
      >
        <Icon name="info" size="inline" />
        <span>{label}</span>
      </button>
      <Dialog onOpenChange={setOpen} open={open}>
        <DialogContent description={rules.title} title={label}>
          <dl className="sb-rules">
            {rules.questions.map((entry) => (
              <div className="sb-rules__item" key={entry.question}>
                <dt>{entry.question}</dt>
                <dd>{entry.answer}</dd>
              </div>
            ))}
          </dl>
          <p className="sb-rules__more">
            <a
              className="sb-link"
              href={`${SHARED_BOOKING_RULES_PATH}#${section}`}
              rel="noreferrer"
              target="_blank"
            >
              <span>Read all the rules</span>
              <Icon name="chevron-right" size="inline" />
            </a>
          </p>
          <DialogActions>
            <DialogClose variant="secondary">Done</DialogClose>
          </DialogActions>
        </DialogContent>
      </Dialog>
    </>
  );
}
